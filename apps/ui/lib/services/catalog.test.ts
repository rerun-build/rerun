import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

import { compileServiceParts } from './compiler'
import { type ServiceManifest, defaultMethod, isPaidApp, serviceManifestSchema, takesSeveralAccounts, usesInstances } from './manifest'

vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: vi.fn() }))
vi.mock('@/lib/composio/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/composio/client')>()), deleteConnectedAccount: vi.fn() }))

const NOTHING_TO_CONNECT = ['autodesk', 'clerk', 'crypto-com', 'godaddy', 'malwarebytes', 'microsoft', 'mozilla', 'nuxt', 'solana', 'trivago', 'ziprecruiter']

// Each row of the seed is one line of SQL literals, its manifest the first that is a JSON object.
function seededManifests(): ServiceManifest[] {
    const seed = readFileSync(fileURLToPath(new URL('../../../../supabase/seed.sql', import.meta.url)), 'utf8')
    return seed
        .split('\n')
        .filter(line => line.startsWith("('"))
        .flatMap(line => {
            const literal = [...line.matchAll(/'((?:[^']|'')*)'/g)].map(match => match[1].replaceAll("''", "'")).find(text => text.startsWith('{'))
            return literal ? [serviceManifestSchema.parse(JSON.parse(literal))] : []
        })
}

function paidManifest(slug: string, appSlug: string): ServiceManifest {
    const serverName = slug.replace('-', '_')
    return serviceManifestSchema.parse({ slug, name: slug, authMethods: [{ id: 'app', kind: 'app', app: { appSlug }, mcpServers: [{ name: serverName, transport: 'http', url: `\${RERUN_HUB_BASE_URL}/api/mcp/apps/${appSlug}` }] }] })
}

const catalog = [...seededManifests(), paidManifest('linkedin-pro', 'linkedin'), paidManifest('whatsapp-pro', 'whatsapp')]

function compiledAs(manifest: ServiceManifest, methodId: string, instanceId: string) {
    const method = manifest.authMethods.find(candidate => candidate.id === methodId)
    const values = Object.fromEntries((method?.inputs ?? []).map(input => [input.key, `${input.key}-of-${instanceId}`]))
    return compileServiceParts(manifest, values, methodId, '${RERUN_AGENT_ID}', { instanceId, label: `Account ${instanceId}` })
}

describe('the whole catalog', () => {
    it('is read from the seed', () => {
        expect(catalog.length).toBeGreaterThan(200)
    })

    it('lets a coworker hold several accounts of every app that has one', () => {
        expect(catalog.filter(manifest => !takesSeveralAccounts(manifest)).map(manifest => manifest.slug).sort()).toEqual(NOTHING_TO_CONNECT)
    })

    it('makes each account an instance, except for the paid apps, which keep one connector', () => {
        const single = catalog.filter(manifest => takesSeveralAccounts(manifest) && !usesInstances(manifest))
        expect(single.map(manifest => manifest.slug).sort()).toEqual(['linkedin-pro', 'whatsapp-pro'])
        expect(single.every(isPaidApp)).toBe(true)
    })

    // Lovable only lets the clients of its own list sign in to its MCP server, and Rerun is not one. The
    // server takes a workspace API key instead (RER-2039).
    it('connects Lovable to its MCP server with a key alone, and says what the key needs next to its field', () => {
        const lovable = catalog.find(manifest => manifest.slug === 'lovable')
        expect(lovable?.authMethods).toMatchObject([{ kind: 'key', inputs: [{ key: 'LOVABLE_API_KEY', secret: true, required: true }] }])
        expect(lovable?.authMethods[0].inputs[0].help).toMatch(/Business or Enterprise.*owner or admin.*credits/)

        const { servers, env } = compiledAs(lovable!, 'default', 'aaaaaa')
        const variable = Object.keys(env)[0]
        expect(servers).toMatchObject([{ transport: 'http', url: 'https://mcp.lovable.dev', headers: { 'Lovable-API-Key': `\${${variable}}` } }])
        expect(env).toEqual({ [variable]: 'LOVABLE_API_KEY-of-aaaaaa' })
    })

    // An account installed before the sign-in existed is on the method `default`, which stays the key one.
    it('signs in to DataForSEO by default, and still takes the API login and password', () => {
        const dataforseo = catalog.find(manifest => manifest.slug === 'dataforseo')!
        expect(defaultMethod(dataforseo)).toMatchObject({ id: 'oauth', kind: 'oauth', inputs: [] })

        const { servers, env, status } = compiledAs(dataforseo, 'default', 'aaaaaa')
        const variable = Object.keys(env)[0]
        expect(status).toBe('active')
        expect(servers).toMatchObject([{ url: 'https://mcp.dataforseo.com/v3/mcp', headers: { Authorization: `Basic \${${variable}}` } }])
        expect(env).toEqual({ [variable]: btoa('DATAFORSEO_USERNAME-of-aaaaaa:DATAFORSEO_PASSWORD-of-aaaaaa') })
    })

    // Pipedrive's OAuth server only registers the redirect URIs of its own list, and Rerun's is not on it
    // (RER-1523). Its MCP server takes the personal API token in `x-api-token` instead.
    it('connects Pipedrive with a personal API token, never through its closed OAuth sign-in', () => {
        const pipedrive = catalog.find(manifest => manifest.slug === 'pipedrive')
        expect(pipedrive?.authMethods).toMatchObject([{ kind: 'key', inputs: [{ key: 'PIPEDRIVE_API_TOKEN', type: 'password', secret: true, required: true }] }])
        expect(pipedrive?.authMethods[0].inputs[0].guide).toContain('https://app.pipedrive.com/settings/api')
        expect(JSON.stringify(pipedrive)).not.toMatch(/OAuth|no API token/)

        const { servers, env } = compiledAs(pipedrive!, pipedrive!.authMethods[0].id, 'aaaaaa')
        expect(servers).toMatchObject([{ transport: 'http', url: 'https://mcp.pipedrive.ai/mcp' }])
        expect(servers[0]).not.toHaveProperty('oauth')
        const header = servers[0].headers?.['x-api-token'] ?? ''
        const tokenVar = Object.keys(env).find(name => header.includes(name))
        expect(tokenVar && env[tokenVar]).toBe('PIPEDRIVE_API_TOKEN-of-aaaaaa')
    })

    it("connects X through Rerun's X app first, asking before it posts, and keeps the read-only token", () => {
        const x = catalog.find(manifest => manifest.slug === 'x')
        expect(x?.authMethods).toMatchObject([
            { id: 'managed', kind: 'managed', recommended: true, managed: { provider: 'x' }, mcpServers: [{ name: 'x', url: '${RERUN_HUB_BASE_URL}/api/mcp/managed/x', askBeforeWriting: true }] },
            { id: 'key', kind: 'key', inputs: [{ key: 'X_BEARER_TOKEN' }] },
        ])
        expect(x?.summary).not.toContain('credit')
        expect(x?.description).toContain('On Rerun Cloud, each call is billed')
    })

    // Atlassian's v1 MCP server only has Jira and Confluence: Bitbucket's tools are on its v2 server, behind its
    // discover and execute tools. `?tools=all` would list 308 tools, sent whole to a CLI provider (RER-1606).
    it("connects Atlassian and Jira to Atlassian's v2 MCP server, the one with Bitbucket", () => {
        const servers = ['atlassian', 'jira'].flatMap(slug => catalog.find(manifest => manifest.slug === slug)?.authMethods.flatMap(method => method.mcpServers) ?? [])
        expect(servers.map(server => server.url)).toEqual(Array(3).fill('https://mcp.atlassian.com/v2/mcp'))
        expect(JSON.stringify(catalog)).not.toMatch(/mcp\.atlassian\.com\/v1|tools=all/)
        const atlassian = catalog.find(manifest => manifest.slug === 'atlassian')
        expect(atlassian?.skills[0]?.body).toMatch(/`discover` tool[\s\S]*`executeRead`[\s\S]*Bitbucket workspace is linked to your Atlassian organization/)
    })

    // Brevo's MCP server reads a dedicated MCP key (base64 JSON, `eyJ…`); a classic `xkeysib-` key is refused as an unknown session.
    it('connects Brevo with its MCP key, never hinting at the classic xkeysib- key', () => {
        const input = catalog.find(manifest => manifest.slug === 'brevo')?.authMethods[0].inputs[0]
        expect(input).toMatchObject({ key: 'BREVO_MCP_TOKEN', placeholder: 'eyJ…' })
        expect(input?.help).toMatch(/\*\*Create MCP server API key\*\*.*not the classic `xkeysib-` key/)
    })

    // Google renamed Maps Grounding Lite to Maps Experience agent tools: the old name is no longer in the Cloud Console's library.
    it('sends the Google Maps key to Maps Experience agent tools, by its name and its direct link', () => {
        const googleMaps = catalog.find(manifest => manifest.slug === 'google-maps')
        expect(googleMaps?.authMethods[0].inputs[0].help).toContain('Maps Experience agent tools in Google Cloud Console (https://console.cloud.google.com/apis/library/mapstools.googleapis.com)')
        expect(JSON.stringify(googleMaps)).not.toContain('Grounding Lite')
    })

    // Intuit's own MCP server answers 403 to every client but its partners, Claude's connector among them.
    it("connects QuickBooks through Composio, never through Intuit's closed MCP server", () => {
        const quickbooks = catalog.find(manifest => manifest.slug === 'intuit')
        expect(quickbooks?.authMethods).toMatchObject([{ kind: 'composio', composio: { toolkit: 'quickbooks' }, mcpServers: [{ url: '${RERUN_HUB_BASE_URL}/api/mcp/composio/intuit' }] }])
        expect(JSON.stringify(catalog)).not.toContain('ai-inc.quickbooks.intuit.com')
        const allowedTools = quickbooks?.authMethods[0].composio?.allowedTools ?? []
        const namedTools = quickbooks?.skills.flatMap(skill => skill.body.match(/QUICKBOOKS_[A-Z_]+/g) ?? []) ?? []
        expect(namedTools.filter(tool => !allowedTools.includes(tool))).toEqual([])
    })

    it('lets a coworker reach, read and file into nested Outlook folders, never delete one', () => {
        const outlook = catalog.find(manifest => manifest.slug === 'outlook')
        const allowedTools = outlook?.authMethods[0].composio?.allowedTools ?? []
        expect(allowedTools).toEqual(expect.arrayContaining(['OUTLOOK_LIST_CHILD_MAIL_FOLDERS', 'OUTLOOK_CREATE_USER_MAIL_FOLDERS_CHILD_FOLDERS', 'OUTLOOK_LIST_MESSAGES', 'OUTLOOK_MOVE_MESSAGE']))
        expect(allowedTools.filter(tool => tool.startsWith('OUTLOOK_DELETE_') && tool.includes('FOLDER'))).toEqual([])
        const namedTools = outlook?.skills.flatMap(skill => skill.body.match(/OUTLOOK_[A-Z_]+/g) ?? []) ?? []
        expect(namedTools).toContain('OUTLOOK_LIST_CHILD_MAIL_FOLDERS')
        expect(namedTools.filter(tool => !allowedTools.includes(tool))).toEqual([])
    })

    it('lets a coworker list the Gmail sending addresses, never change one', () => {
        const gmail = catalog.find(manifest => manifest.slug === 'gmail')
        const allowedTools = gmail?.authMethods[0].composio?.allowedTools ?? []
        expect(allowedTools).toEqual(expect.arrayContaining(['GMAIL_LIST_SEND_AS', 'GMAIL_SEND_EMAIL', 'GMAIL_CREATE_EMAIL_DRAFT']))
        expect(allowedTools.filter(tool => tool.includes('SEND_AS') && tool !== 'GMAIL_LIST_SEND_AS')).toEqual([])
        const namedTools = gmail?.skills.flatMap(skill => skill.body.match(/GMAIL_[A-Z_]+/g) ?? []) ?? []
        expect(namedTools).toContain('GMAIL_LIST_SEND_AS')
        expect(namedTools.filter(tool => !allowedTools.includes(tool))).toEqual([])
    })

    it('lets a coworker add and fix the subtitle tracks of a YouTube video, never delete one', () => {
        const youtube = catalog.find(manifest => manifest.slug === 'youtube')
        const allowedTools = youtube?.authMethods[0].composio?.allowedTools ?? []
        expect(allowedTools).toEqual(expect.arrayContaining(['YOUTUBE_UPLOAD_CAPTION_TRACK', 'YOUTUBE_UPLOAD_CAPTION_MEDIA', 'YOUTUBE_UPDATE_CAPTION']))
        expect(allowedTools).not.toContain('YOUTUBE_DELETE_CAPTION_TRACK')
        const namedTools = youtube?.skills.flatMap(skill => skill.body.match(/YOUTUBE_[A-Z0-9_]+/g) ?? []) ?? []
        expect(namedTools.filter(tool => !allowedTools.includes(tool))).toEqual([])
    })

    // Every carousel that failed with "Invalid parameter" passed both the app-scoped id GET_USER_INFO
    // returns and share_to_feed, which Meta reads on Reels only (RER-945).
    it('has a coworker pass "me" as the Instagram account and leave share_to_feed out of a carousel', () => {
        const body = catalog.find(manifest => manifest.slug === 'instagram')?.skills[0]?.body ?? ''
        expect(body).toContain('`ig_user_id: "me"` to every tool that asks for it, never the `id`')
        expect(body).not.toContain('numeric account id it returns')
        expect(body).toMatch(/Carousel .*CREATE_CAROUSEL_CONTAINER.* Never pass `share_to_feed`: it is for Reels only\./)
    })

    // Threads signs in to Rerun's own Meta app, whose consent screen says Rerun: never offered in white label.
    // Two of the toolkit's permissions, locations and sharing to Instagram, are not asked for (RER-1714).
    it('connects Threads through Composio in the classic cloud alone, with a skill that stays within what it may do', () => {
        const threads = catalog.find(manifest => manifest.slug === 'threads')
        expect(threads?.authMethods).toMatchObject([{ kind: 'composio', composio: { toolkit: 'threads' }, mcpServers: [{ url: '${RERUN_HUB_BASE_URL}/api/mcp/composio/threads' }] }])
        expect(threads?.authMethods[0].composio?.whiteLabelAuthConfigId).toBeUndefined()
        const allowedTools = threads?.authMethods[0].composio?.allowedTools ?? []
        expect(allowedTools).toEqual(expect.arrayContaining(['THREADS_CREATE_POST', 'THREADS_CREATE_REPLY', 'THREADS_LIST_MY_POSTS', 'THREADS_GET_POST_INSIGHTS']))
        expect(allowedTools.filter(tool => tool.includes('LOCATION') || tool === 'THREADS_CREATE_AND_SHARE_POST')).toEqual([])
        const body = threads?.skills[0]?.body ?? ''
        expect(body).toContain('rerun_hub_publish_file')
        const namedTools = body.match(/(?<=threads_)THREADS_[A-Z_]+/g) ?? []
        expect(namedTools).toContain('THREADS_CREATE_POST')
        expect(namedTools.filter(tool => !allowedTools.includes(tool))).toEqual([])
    })

    // A Google Ads connection reads the account whose ID was typed when connecting, and its sub-accounts
    // when it is a manager: an agency that typed a client's ID was told to add a login on each client (RER-1165).
    it('has a coworker find the account its Google Ads connection reaches before reading another one', () => {
        const body = catalog.find(manifest => manifest.slug === 'google-ads')?.skills[0]?.body ?? ''
        expect(body).toContain('`GOOGLEADS_SEARCH_GAQL` without `customer_id`: `SELECT customer.id, customer.descriptive_name, customer.manager FROM customer`')
        expect(body).toContain("reconnect Google Ads and enter the manager (MCC) account's ID as Customer ID")
        expect(body).toContain('Never ask them to add a login to each client account.')
    })

    // Bid strategies counted noise the customer had to clean up by hand in Google Ads (RER-1359).
    it('lets a coworker change an existing Google Ads conversion action once the user approved it', () => {
        const googleAds = catalog.find(manifest => manifest.slug === 'google-ads')
        const allowedTools = googleAds?.authMethods[0].composio?.allowedTools ?? []
        expect(allowedTools).toContain('GOOGLEADS_MUTATE_CONVERSION_ACTIONS')
        const body = googleAds?.skills[0]?.body ?? ''
        expect(body).toContain('FROM conversion_action')
        expect(body).toContain('call `request_approval` with one approval per action')
        expect(body).toMatch(/## Conversion actions[\s\S]*`validate_only: true` first[\s\S]*## Never without an explicit go-ahead/)
        expect(body).toContain('Never create one.')
        const namedTools = googleAds?.skills.flatMap(skill => skill.body.match(/GOOGLEADS_[A-Z0-9_]+/g) ?? []) ?? []
        expect(namedTools.filter(tool => !allowedTools.includes(tool))).toEqual([])
    })

    // A customer had to open an empty quote in Zoho Books by hand for its coworker to fill it in (RER-1414).
    it('lets a coworker create a Zoho Books estimate as a draft, never delete one', () => {
        const zohoBooks = catalog.find(manifest => manifest.slug === 'zoho-books')
        const allowedTools = zohoBooks?.authMethods[0].composio?.allowedTools ?? []
        expect(allowedTools).toContain('ZOHO_BOOKS_CREATE_ESTIMATE')
        expect(allowedTools.filter(tool => tool.startsWith('ZOHO_BOOKS_DELETE_'))).toEqual([])
        const body = zohoBooks?.skills[0]?.body ?? ''
        expect(body).toContain('ZOHO_BOOKS_CREATE_ESTIMATE: it starts as a draft and nothing is sent.')
        expect(body).toContain('filtered by `account_id`, or create one with ZOHO_BOOKS_CREATE_ITEM and `sales_account_id`')
        expect(body).toContain('next with ZOHO_BOOKS_UPDATE_ESTIMATE')
        expect(body).not.toContain('Estimates, sales orders and purchase orders can be read and updated but not created')
        const namedTools = zohoBooks?.skills.flatMap(skill => skill.body.match(/ZOHO_BOOKS_[A-Z0-9_]+/g) ?? []) ?? []
        expect(namedTools.filter(tool => !allowedTools.includes(tool))).toEqual([])
    })

    // A customer had to publish a PowerPoint of the workspace for Canva to import it by its URL (RER-1942).
    it('sends a file of the workspace to Canva directly, by a URL only when it is online already', () => {
        const canva = catalog.find(manifest => manifest.slug === 'canva')
        const allowedTools = canva?.authMethods[0].composio?.allowedTools ?? []
        const body = canva?.skills[0]?.body ?? ''
        for (const tool of ['CANVA_CREATE_DESIGN_IMPORT_JOB', 'CANVA_RETRIEVE_DESIGN_IMPORT_JOB_STATUS', 'CANVA_CREATE_ASSET_UPLOAD_JOB', 'CANVA_FETCH_ASSET_UPLOAD_JOB_STATUS']) {
            expect(allowedTools).toContain(tool)
            expect(body).toContain(tool)
        }
        expect(body).toContain('never publish it nor ask for a public link')
        expect(body).toContain('Only a file that is already online, or one over 25 MB, goes by its URL')
        const namedTools = body.match(/CANVA_[A-Z0-9_]+/g) ?? []
        expect(namedTools.filter(tool => !allowedTools.includes(tool))).toEqual([])
    })

    // cob-shopify-mcp ships a whole fulfillment order at a time; Rerun's fork takes the lines to ship (RER-981).
    it('lets a coworker ship a Shopify order, whole or line by line, with the scopes it needs asked at connection', () => {
        const shopify = catalog.find(manifest => manifest.slug === 'shopify')
        const methods = shopify?.authMethods ?? []
        expect(methods.map(method => method.id)).toEqual(['client_credentials', 'default'])
        for (const method of methods) {
            const [server] = method.mcpServers
            expect(server.args).toEqual(['-y', 'github:Rerun-build/cob-shopify-mcp#v0.12.1-rerun.1', 'start'])
            const disabled = server.env.COB_SHOPIFY_DISABLE.split(',')
            expect(disabled.filter(tool => ['create_fulfillment', 'update_fulfillment_tracking', 'get_fulfillment_orders', 'get_order_fulfillment_status'].includes(tool))).toEqual([])
        }
        const guide = methods[0].inputs.find(input => input.key === 'SHOPIFY_CLIENT_ID')?.guide ?? ''
        for (const scope of ['read_merchant_managed_fulfillment_orders', 'write_merchant_managed_fulfillment_orders', 'read_third_party_fulfillment_orders', 'write_third_party_fulfillment_orders']) expect(guide).toContain(`\`${scope}\``)
        const body = shopify?.skills[0]?.body ?? ''
        expect(body).toMatch(/`get_fulfillment_orders`.*`create_fulfillment`.*`line_items`.*`notify_customer: true` only when the user asked/)
    })

    // A customer checked their Meta tracking by hand in Events Manager and wanted a connection that cannot touch a campaign (RER-1413).
    it('connects Meta Ads read and write as before, or read only, and reads Pixel quality either way', () => {
        const metaAds = catalog.find(manifest => manifest.slug === 'meta-ads')
        const methods = metaAds?.authMethods ?? []
        expect(methods.map(method => [method.id, method.label, method.recommended])).toEqual([
            ['default', 'Read and write', true],
            ['read-only', 'Read only', false],
        ])
        for (const method of methods) {
            expect(method.mcpServers[0].args).toEqual(['-y', 'github:Rerun-build/meta-ads-mcp-server#v1.5.1-rerun.1'])
            expect(method.inputs.map(input => [input.key, input.secret, input.required])).toEqual([['META_ADS_ACCESS_TOKEN', true, true]])
        }
        const [readWrite, readOnly] = methods.map(method => compileServiceParts(metaAds!, { META_ADS_ACCESS_TOKEN: 'EAAB-token' }, method.id, '${RERUN_AGENT_ID}').servers[0].env)
        expect(readWrite.META_ADS_ENABLE_WRITE_TOOLS).toBe('true')
        expect(readOnly).not.toHaveProperty('META_ADS_ENABLE_WRITE_TOOLS')
        expect(readOnly.META_ADS_ACCESS_TOKEN).toBe(readWrite.META_ADS_ACCESS_TOKEN)
        expect(methods[1].inputs[0].help).toMatch(/^Token with `ads_read` only\./)
        const body = metaAds?.skills[0]?.body ?? ''
        for (const tool of ['meta_ads_list_ad_account_pixels', 'meta_ads_get_pixel_stats', 'meta_ads_get_dataset_quality']) expect(body).toContain(tool)
        expect(body).toContain('this connection is read only: say so')
        expect(metaAds?.description).not.toMatch(/Rerun/)
    })

    // Composio's Google app is not verified for analytics.edit: asking for it made Google block every new
    // connection, reading included (RER-1539). The Key Events of RER-1413 left with it.
    it('keeps Google Analytics read-only, so its connection asks Google for nothing but reading', () => {
        const analytics = catalog.find(manifest => manifest.slug === 'google-analytics')
        const allowedTools = analytics?.authMethods[0].composio?.allowedTools ?? []
        expect(allowedTools.filter(tool => /_(CREATE|UPDATE|DELETE|ARCHIVE|SOFT_DELETE)_/.test(tool))).toEqual([])
        const body = analytics?.skills[0]?.body ?? ''
        expect(body).toContain('This connector is read-only.')
        expect(body).not.toContain('request_approval')
        expect(analytics?.summary).toBe('Query GA4 traffic, conversions and realtime reports.')
        const namedTools = analytics?.skills.flatMap(skill => skill.body.match(/GOOGLE_ANALYTICS_[A-Z0-9_]+/g) ?? []) ?? []
        expect(namedTools.filter(tool => !allowedTools.includes(tool))).toEqual([])
    })

    const compiled = catalog.filter(usesInstances).flatMap(manifest => manifest.authMethods.map(method => ({ slug: manifest.slug, methodId: method.id, manifest })))

    it.each(compiled)('keeps two accounts of $slug ($methodId) apart', ({ manifest, methodId }) => {
        const first = compiledAs(manifest, methodId, 'aaaaaa')
        const second = compiledAs(manifest, methodId, 'bbbbbb')

        const names = (parts: typeof first) => [...parts.servers.map(server => server.name), ...Object.keys(parts.env)]
        expect(names(first).filter(name => names(second).includes(name))).toEqual([])

        const sharedBodies = second.skills.filter(skill => first.skills.some(other => other.name === skill.name))
        for (const skill of sharedBodies) expect(first.skills.find(other => other.name === skill.name)?.body).toBe(skill.body)

        // A variable no server reads only reaches the model through a skill that names it.
        const servers = JSON.stringify(second.servers)
        const bodies = second.skills.map(skill => skill.body).join('\n')
        for (const [variable, value] of Object.entries(second.env)) if (!servers.includes(variable) && !servers.includes(value)) expect(bodies).toContain(variable)
        for (const value of Object.values(first.env)) expect(bodies).not.toContain(value)
    })
})
