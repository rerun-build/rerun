import { paidAppFlags } from '@rerun/cloud/apps.server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createVaultItem, deleteVaultItem, getVaultItem, getVaultItemMcpStatuses, listVaultItems, patchVaultItem, updateVaultItemEnv } from '@/lib/engine/vault-client'
import { serviceManifestSchema } from '@/lib/services/manifest'
import { fetchPublic } from '@/lib/net/public-fetch'
import { withServiceRole } from '@/test/service-role'
import { fakeSupabase, tableResolver } from '@/test/supabase-fake'
import { addTestedVaultMcp, addVaultApi, addVaultMcp, addVaultSecret, addVaultService, reconfigureVaultService, vaultCatalog } from './vault-install.service'
import { vaultServerName } from '@/lib/vault/server-name'
import { catalogRows } from './catalog-rows.service'
import { loadManifest, toAuthMethodSummaries } from './services.service'
import { hiddenSlugsOf } from './service-editions.service'
import { assertManagesCoworker } from './vault.service'
import { supportsVaultApi } from '@/lib/engine/client'
import { addVaultApiInputSchema } from '@rerun/contracts'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('./catalog-rows.service', () => ({ catalogRows: vi.fn() }))
vi.mock('@rerun/cloud/apps.server', () => ({ paidAppFlags: vi.fn() }))
vi.mock('@/lib/engine/vault-client', () => ({ createVaultItem: vi.fn(async (_c: unknown, input: Record<string, unknown>) => ({ id: 'new', ...input })), attachVaultItem: vi.fn(), getVaultItem: vi.fn(), listVaultItems: vi.fn(), updateVaultItemEnv: vi.fn(), patchVaultItem: vi.fn(), deleteVaultItem: vi.fn(), getVaultItemMcpStatuses: vi.fn(async () => null) }))
vi.mock('./services.service', () => {
    const loadManifest = vi.fn()
    return { loadManifest, loadWorkspaceManifest: (slug: string) => loadManifest(slug), toAuthMethodSummaries: vi.fn() }
})
vi.mock('./service-editions.service', () => ({ hiddenSlugsOf: vi.fn(async () => []) }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({ organizationId: null, name: 'Rerun' })) }))
vi.mock('@/lib/net/public-fetch', () => ({ fetchPublic: vi.fn() }))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<object>()), supportsVaultApi: vi.fn(async () => true) }))
vi.mock('./vault.service', async () => ({
    rethrowConflict: (await vi.importActual<typeof import('./vault.service')>('./vault.service')).rethrowConflict,
    readItem: async (ctx: { conn: never }, id: string) => (await import('@/lib/engine/vault-client')).getVaultItem(ctx.conn, id),
    requireManageShared: (await vi.importActual<typeof import('./vault.service')>('./vault.service')).requireManageShared,
    vaultContext: vi.fn(async (actor?: unknown) => {
        const alice = { id: 'alice', engineAgentId: 'e-alice', name: 'Alice', spaceId: 'box' }
        return { actor: actor ?? { kind: 'user', userId: 'user-1', workspaceId: 7 }, conn: {}, coworkers: [alice], byEngineId: new Map([[alice.engineAgentId, alice]]) }
    }),
    assertCanAdd: vi.fn(async () => {}),
    assertCanChangeItem: vi.fn(async () => {}),
    assertManagesCoworker: vi.fn(async (ctx: { coworkers: { id: string }[] }, id: string) => ctx.coworkers.find(c => c.id === id)),
    shareVaultEntry: vi.fn(async (id: string) => ({ id, sharedWithAll: true })),
    recordVaultAdded: vi.fn(),
}))

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getVaultItemMcpStatuses).mockReset().mockResolvedValue(null)
    withServiceRole(fakeSupabase())
})

const MCP_HEADERS = { 'x-rerun-key': '${RERUN_API_KEY}', 'x-rerun-agent': '${agent.id}' }

const WHATSAPP_PRO = {
    slug: 'whatsapp-pro',
    name: 'WhatsApp Pro',
    icon: null,
    category: 'crm',
    summary: 'Read and answer WhatsApp conversations',
    manifest: {
        slug: 'whatsapp-pro',
        name: 'WhatsApp Pro',
        summary: 'Read and answer WhatsApp conversations',
        category: 'crm',
        authMethods: [
            {
                id: 'app',
                kind: 'app',
                label: 'Pick a WhatsApp number',
                recommended: true,
                inputs: [],
                envKeys: [],
                app: { appSlug: 'whatsapp' },
                mcpServers: [{ name: 'whatsapp_pro', transport: 'http', url: '${RERUN_HUB_BASE_URL}/api/mcp/apps/whatsapp', headers: MCP_HEADERS, args: [], env: {} }],
            },
        ],
    },
}

const GMAIL = {
    slug: 'gmail',
    name: 'Gmail',
    icon: null,
    category: 'productivity',
    summary: 'Read and send email',
    manifest: {
        slug: 'gmail',
        name: 'Gmail',
        summary: 'Read and send email',
        category: 'productivity',
        authMethods: [
            {
                id: 'composio',
                kind: 'composio',
                label: 'Connect with Google',
                recommended: true,
                inputs: [],
                envKeys: [],
                composio: { toolkit: 'gmail', allowedTools: [], authConfigId: 'ac_1' },
                mcpServers: [{ name: 'gmail', transport: 'http', url: '${RERUN_HUB_BASE_URL}/api/mcp/composio/gmail', headers: MCP_HEADERS, args: [], env: {} }],
            },
        ],
    },
}

function offered(catalog: { manifest: unknown }[]) {
    vi.mocked(catalogRows).mockResolvedValue(catalog.map(row => ({ ...row, manifest: serviceManifestSchema.parse(row.manifest) })) as never)
}

function keyApp(slug: string, name: string) {
    return {
        slug,
        name,
        icon: null,
        category: 'productivity',
        summary: name,
        manifest: { slug, name, summary: name, category: 'productivity', inputs: [{ key: `${slug.toUpperCase().replace(/-/g, '_')}_KEY`, label: 'API key', type: 'password', secret: true, required: true }] },
    }
}

const LONG_CATALOG = [...Array.from({ length: 70 }, (_, i) => keyApp(`app-${i + 1}`, `App ${String(i + 1).padStart(3, '0')}`)), keyApp('zapier', 'Zapier')]

describe('vaultCatalog', () => {
    beforeEach(() => {
        offered([WHATSAPP_PRO, GMAIL])
        vi.mocked(toAuthMethodSummaries).mockImplementation(manifest => manifest.authMethods.map(method => ({ id: method.id, label: method.label, kind: method.kind, recommended: method.recommended, inputs: method.inputs, requiresSecrets: false })))
    })

    it('offers a paid app the plan sells, to be connected in its own window', async () => {
        vi.mocked(paidAppFlags).mockResolvedValue({ linkedin: true, whatsapp: true })
        offered([WHATSAPP_PRO])
        const apps = await vaultCatalog(7, { query: 'whatsapp' })
        expect(apps).toEqual([expect.objectContaining({ slug: 'whatsapp-pro', paidApp: 'whatsapp', authMethods: [] })])
    })

    it('leaves a paid app out where the plan does not sell it', async () => {
        offered([WHATSAPP_PRO])
        vi.mocked(paidAppFlags).mockResolvedValue({})
        expect(await vaultCatalog(7, { query: 'whatsapp' })).toEqual([])
        expect(await vaultCatalog(7)).toEqual([])
    })

    it('leaves out a paid app the caller has no screen for, and keeps the app it replaced', async () => {
        vi.mocked(paidAppFlags).mockResolvedValue({ whatsapp: true })
        vi.mocked(hiddenSlugsOf).mockImplementation(async (_workspaceId, keepReplaced) => (keepReplaced?.('whatsapp-pro') ? [] : ['whatsapp']))
        offered([WHATSAPP_PRO, keyApp('whatsapp', 'WhatsApp'), GMAIL])

        expect((await vaultCatalog(7, { connects: () => false })).map(app => app.slug)).toEqual(['whatsapp', 'gmail'])
        expect((await vaultCatalog(7)).map(app => app.slug)).toEqual(['whatsapp-pro', 'gmail'])
    })

    it('offers an app that signs in through Composio, browsed or searched', async () => {
        vi.mocked(paidAppFlags).mockResolvedValue({ linkedin: true, whatsapp: true })
        const gmail = expect.objectContaining({ slug: 'gmail', authMethods: [expect.objectContaining({ kind: 'composio' })] })
        expect(await vaultCatalog(7)).toContainEqual(gmail)
        expect(await vaultCatalog(7, { query: 'gmail' })).toContainEqual(gmail)
    })

    it('puts the paid apps first when nothing is searched, wherever their name falls', async () => {
        vi.mocked(paidAppFlags).mockResolvedValue({ linkedin: true, whatsapp: true })
        offered([GMAIL, WHATSAPP_PRO])
        expect((await vaultCatalog(7)).map(app => app.slug)).toEqual(['whatsapp-pro', 'gmail'])
    })

    it('lists a paid app once', async () => {
        vi.mocked(paidAppFlags).mockResolvedValue({ linkedin: true, whatsapp: true })
        expect((await vaultCatalog(7)).filter(app => app.slug === 'whatsapp-pro')).toHaveLength(1)
    })

    it('offers every app of a long catalog when browsed, down to the end of the alphabet', async () => {
        vi.mocked(paidAppFlags).mockResolvedValue({})
        offered(LONG_CATALOG)
        const slugs = (await vaultCatalog(7)).map(app => app.slug)
        expect(slugs).toHaveLength(LONG_CATALOG.length)
        expect(slugs).toContain('zapier')
    })

    it('returns every match of a broad search', async () => {
        vi.mocked(paidAppFlags).mockResolvedValue({})
        offered(LONG_CATALOG)
        expect((await vaultCatalog(7, { query: 'a' })).map(app => app.slug)).toContain('zapier')
        expect((await vaultCatalog(7, { query: 'ZAP' })).map(app => app.slug)).toEqual(['zapier'])
    })
})

const GETXAPI = serviceManifestSchema.parse({
    slug: 'getxapi',
    name: 'GetXAPI',
    inputs: [{ key: 'GETXAPI_KEY', label: 'GetXAPI API key', type: 'password', secret: true, required: true }],
    mcpServers: [{ name: 'getxapi', transport: 'stdio', command: 'npx', args: ['-y', '@getxapi/mcp@latest'], env: { GETXAPI_KEY: '${input.GETXAPI_KEY}' } }],
})

describe('addVaultService', () => {
    beforeEach(() => {
        vi.mocked(loadManifest).mockResolvedValue(GETXAPI)
        vi.mocked(toAuthMethodSummaries).mockReturnValue([])
    })

    it('gives the second account of any app its own server and variables, so both fit on one coworker', async () => {
        vi.mocked(listVaultItems).mockResolvedValue([{ id: 'first', slug: 'getxapi' }] as never)
        await addVaultService({ slug: 'getxapi', values: { GETXAPI_KEY: 'key-2' } })

        const input = vi.mocked(createVaultItem).mock.calls[0][1]
        const instanceId = input.instanceId as string
        expect(instanceId).toMatch(/^[a-z0-9]{6}$/)
        expect(input).toMatchObject({ slug: 'getxapi', label: 'GetXAPI 2' })
        expect(input.mcpServers?.map(server => server.name)).toEqual([`getxapi-${instanceId}`])
        expect(input.env).toEqual({ [`RERUN_SVC_GETXAPI_${instanceId.toUpperCase()}_GETXAPI_KEY`]: 'key-2' })
    })

    it('keeps the plain names for the first account', async () => {
        vi.mocked(listVaultItems).mockResolvedValue([])
        await addVaultService({ slug: 'getxapi', values: { GETXAPI_KEY: 'key-1' } })

        const input = vi.mocked(createVaultItem).mock.calls[0][1]
        expect(input).not.toHaveProperty('instanceId')
        expect(input.mcpServers?.map(server => server.name)).toEqual(['getxapi'])
        expect(input.env).toEqual({ RERUN_SVC_GETXAPI_GETXAPI_KEY: 'key-1' })
    })
})

// RER-549: the Vault stored a key without ever dialing it, so a masked or refused one showed as connected.
describe('a key added from the Vault is tested before it reads as connected', () => {
    const BUFFER = serviceManifestSchema.parse({
        slug: 'buffer',
        name: 'Buffer',
        inputs: [{ key: 'BUFFER_KEY', label: 'Buffer personal API key', type: 'password', secret: true, required: true }],
        mcpServers: [{ name: 'buffer', transport: 'http', url: 'https://mcp.buffer.test/mcp', headers: { Authorization: 'Bearer ${input.BUFFER_KEY}' } }],
    })
    const status = (fields: Record<string, unknown>) => [{ name: 'buffer', transport: 'http', toolCount: 0, ...fields }] as never

    beforeEach(() => {
        vi.mocked(loadManifest).mockResolvedValue(BUFFER)
        vi.mocked(toAuthMethodSummaries).mockReturnValue([])
        vi.mocked(listVaultItems).mockResolvedValue([])
    })

    it('refuses a masked key before anything is stored', async () => {
        await expect(addVaultService({ slug: 'buffer', values: { BUFFER_KEY: '••••••••abcd' } })).rejects.toMatchObject({ code: 'serviceKeyMasked', params: { name: 'Buffer' } })
        expect(createVaultItem).not.toHaveBeenCalled()
    })

    it('answers the tools a key that passes reaches', async () => {
        vi.mocked(getVaultItemMcpStatuses).mockResolvedValueOnce(status({ status: 'connected', toolCount: 14 }))
        await expect(addVaultService({ slug: 'buffer', values: { BUFFER_KEY: 'good' } })).resolves.toMatchObject({ status: 'installed', test: { outcome: 'passed', host: 'mcp.buffer.test', toolCount: 14 } })
        expect(getVaultItemMcpStatuses).toHaveBeenCalledWith({}, 'new', ['buffer'])
    })

    it('deletes the entry it just added when the app refuses the key', async () => {
        vi.mocked(getVaultItemMcpStatuses).mockResolvedValueOnce(status({ status: 'needs_auth', error: 'Unauthorized (HTTP 401)' }))
        await expect(addVaultService({ slug: 'buffer', values: { BUFFER_KEY: 'wrong' }, agentIds: ['alice'] })).rejects.toMatchObject({ code: 'serviceKeyRejected' })
        expect(deleteVaultItem).toHaveBeenCalledWith({}, 'new')
    })

    it('keeps the key through an outage of the app', async () => {
        vi.mocked(getVaultItemMcpStatuses).mockResolvedValueOnce(status({ status: 'error', error: 'no answer within 15s' }))
        await expect(addVaultService({ slug: 'buffer', values: { BUFFER_KEY: 'good' } })).resolves.toMatchObject({ status: 'installed', test: { outcome: 'outage' } })
        expect(deleteVaultItem).not.toHaveBeenCalled()
    })

    it('empties an entry configured again with a key the app refuses, instead of leaving a second one', async () => {
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'buffer-1', kind: 'service', slug: 'buffer', authMethodId: 'default', envKeys: [] } as never)
        vi.mocked(createVaultItem).mockClear()
        vi.mocked(patchVaultItem).mockResolvedValueOnce({ id: 'buffer-1', kind: 'service', slug: 'buffer', envKeys: ['RERUN_SVC_BUFFER_BUFFER_KEY'], mcpServers: [{ name: 'buffer', url: 'https://mcp.buffer.test/mcp' }], agentIds: [], sharedWithAll: false } as never)
        vi.mocked(getVaultItemMcpStatuses).mockResolvedValueOnce(status({ status: 'error', error: 'Streamable HTTP error: forbidden (HTTP 403)' }))
        await expect(reconfigureVaultService('buffer-1', { BUFFER_KEY: 'no-scope' }, undefined)).rejects.toMatchObject({ code: 'serviceKeyForbidden' })
        expect(patchVaultItem).toHaveBeenLastCalledWith({}, 'buffer-1', { status: 'needs_config', mcpServers: [], skills: [], oauth: null })
        expect(createVaultItem).not.toHaveBeenCalled()
    })
})

describe('addVaultService, for an app that signs in through Composio', () => {
    const gmail = serviceManifestSchema.parse(GMAIL.manifest)

    beforeEach(() => {
        vi.stubEnv('COMPOSIO_API_KEY', 'key')
        vi.mocked(loadManifest).mockResolvedValue(gmail)
        vi.mocked(toAuthMethodSummaries).mockReturnValue([])
        vi.mocked(listVaultItems).mockResolvedValue([])
    })

    afterEach(() => vi.unstubAllEnvs())

    it('waits on its sign-in, with no coworker, the first account and the next ones', async () => {
        expect(await addVaultService({ slug: 'gmail' })).toMatchObject({ status: 'needs_auth', composio: { toolkit: 'gmail', serverName: 'gmail' } })
        expect(vi.mocked(createVaultItem).mock.calls[0][1]).toMatchObject({ status: 'needs_auth', agentIds: [] })

        vi.mocked(listVaultItems).mockResolvedValue([{ id: 'first', slug: 'gmail' }] as never)
        const second = await addVaultService({ slug: 'gmail' })
        const { instanceId, label } = vi.mocked(createVaultItem).mock.calls[1][1]
        expect(label).toBe('Gmail 2')
        expect(second).toMatchObject({ status: 'needs_auth', composio: { toolkit: 'gmail', serverName: `gmail-${instanceId}` } })
    })

    it('makes no entry on an install that cannot sign in to it', async () => {
        vi.stubEnv('COMPOSIO_API_KEY', '')
        await expect(addVaultService({ slug: 'gmail' })).rejects.toMatchObject({ code: 'composioNotConfigured' })
        expect(createVaultItem).not.toHaveBeenCalled()
    })
})

describe('addVaultSecret', () => {
    it('stores one variable, attached to the coworkers picked', async () => {
        await addVaultSecret({ name: 'Stripe key', key: ' STRIPE_API_KEY ', value: 'sk_live_1', agentIds: ['alice'] })
        expect(createVaultItem).toHaveBeenCalledWith({}, { kind: 'secret', name: 'Stripe key', env: { STRIPE_API_KEY: 'sk_live_1' }, agentIds: ['e-alice'], createdBy: 'user-1' })
        expect(assertManagesCoworker).toHaveBeenCalled()
    })
})

describe('addVaultApi', () => {
    const planning = { name: 'Planning API', baseUrl: 'https://api.planning.test/v1', methods: ['GET', 'POST'] as ('GET' | 'POST')[] }

    it('keeps the credentials in variables of the entry, named after it, and the API beside them', async () => {
        vi.mocked(listVaultItems).mockResolvedValue([{ envKeys: ['VAULT_PLANNING_API_USERNAME', 'VAULT_PLANNING_API_PASSWORD'] }] as never)
        await addVaultApi({ ...planning, auth: { mode: 'basic', username: 'planner', password: 'pass' }, agentIds: ['alice'] })
        expect(createVaultItem).toHaveBeenCalledWith({}, {
            kind: 'secret',
            name: 'Planning API',
            env: { VAULT_PLANNING_API_2_USERNAME: 'planner', VAULT_PLANNING_API_2_PASSWORD: 'pass' },
            api: { baseUrl: 'https://api.planning.test/v1', methods: ['GET', 'POST'], auth: { scheme: 'basic', usernameVar: 'VAULT_PLANNING_API_2_USERNAME', passwordVar: 'VAULT_PLANNING_API_2_PASSWORD' } },
            agentIds: ['e-alice'],
            createdBy: 'user-1',
        })
    })

    it('stores a bearer token, or nothing for an API without authentication', async () => {
        vi.mocked(listVaultItems).mockResolvedValue([])
        await addVaultApi({ ...planning, auth: { mode: 'bearer', token: 'tok' } })
        expect(vi.mocked(createVaultItem).mock.calls[0]![1]).toMatchObject({ env: { VAULT_PLANNING_API_TOKEN: 'tok' }, api: { auth: { scheme: 'bearer', tokenVar: 'VAULT_PLANNING_API_TOKEN' } } })
        await addVaultApi({ ...planning, auth: { mode: 'none' } })
        expect(vi.mocked(createVaultItem).mock.calls[1]![1]).toMatchObject({ env: {}, api: { auth: { scheme: 'none' } } })
    })

    it('keeps a key given as the username alone, without an empty password', async () => {
        vi.mocked(listVaultItems).mockResolvedValue([])
        await addVaultApi({ ...planning, auth: { mode: 'basic', username: 'sk_live_key', password: '' } })
        expect(vi.mocked(createVaultItem).mock.calls[0]![1]).toMatchObject({ env: { VAULT_PLANNING_API_USERNAME: 'sk_live_key' }, api: { auth: { scheme: 'basic', usernameVar: 'VAULT_PLANNING_API_USERNAME', passwordVar: 'VAULT_PLANNING_API_PASSWORD' } } })
        expect(vi.mocked(createVaultItem).mock.calls[0]![1].env).not.toHaveProperty('VAULT_PLANNING_API_PASSWORD')
    })

    it('refuses an API in Basic with neither a username nor a password', () => {
        expect(addVaultApiInputSchema.safeParse({ ...planning, auth: { mode: 'basic', username: '', password: '' } }).success).toBe(false)
        expect(addVaultApiInputSchema.safeParse({ ...planning, auth: { mode: 'basic', username: 'key', password: '' } }).success).toBe(true)
    })

    it('refuses on a machine that would hand the credentials to the shell', async () => {
        vi.mocked(supportsVaultApi).mockResolvedValueOnce(false)
        await expect(addVaultApi({ ...planning, auth: { mode: 'none' } })).rejects.toMatchObject({ code: 'vaultApiUnsupported' })
        expect(createVaultItem).not.toHaveBeenCalled()
    })
})

describe('addVaultMcp', () => {
    it("keeps a header's secret in the entry's variables, the server only naming it", async () => {
        const item = await addVaultMcp({ name: 'Company docs', url: 'https://docs.acme.test/mcp', headers: [{ name: 'Authorization', value: 'Bearer abc' }] })
        const input = vi.mocked(createVaultItem).mock.calls[0][1]
        expect(input).toMatchObject({ kind: 'mcp', name: 'Company docs', env: { VAULT_COMPANY_DOCS_AUTHORIZATION: 'Bearer abc' } })
        expect(input.mcpServers).toEqual([{ name: 'company-docs', url: 'https://docs.acme.test/mcp', headers: { Authorization: '${VAULT_COMPANY_DOCS_AUTHORIZATION}' } }])
        expect(input).not.toHaveProperty('oauth')
        expect(JSON.stringify(input.mcpServers)).not.toContain('abc')
        expect(item.id).toBe('new')
    })

    it('offers a browser sign-in to a remote server with no key, and none to a command', async () => {
        await addVaultMcp({ name: 'Linear', url: 'https://mcp.linear.app/mcp' })
        expect(vi.mocked(createVaultItem).mock.calls[0][1]).toMatchObject({ oauth: { serverName: 'linear', url: 'https://mcp.linear.app/mcp' } })
        await addVaultMcp({ name: 'Local files', command: 'npx', args: ['-y', 'files-mcp'] })
        const local = vi.mocked(createVaultItem).mock.calls[1][1]
        expect(local).not.toHaveProperty('oauth')
        expect(local.mcpServers).toEqual([{ name: 'local-files', command: 'npx', args: ['-y', 'files-mcp'], headers: {} }])
    })

    it('starts signed out a server that turns away a call without a token, so it never reads as connected', async () => {
        vi.mocked(fetchPublic).mockResolvedValueOnce(new Response(null, { status: 401, headers: { 'www-authenticate': 'Bearer resource_metadata="https://api.canva.com/.well-known/oauth-protected-resource/connect/v1/mcp"' } }))
        await addVaultMcp({ name: 'Canva', url: 'https://api.canva.com/connect/v1/mcp' })
        expect(vi.mocked(createVaultItem).mock.calls[0][1]).toMatchObject({ status: 'needs_auth', oauth: { serverName: 'canva', url: 'https://api.canva.com/connect/v1/mcp' } })
    })

    it('leaves connected a server that answers without a token, and one that cannot be reached', async () => {
        vi.mocked(fetchPublic).mockResolvedValueOnce(new Response('{}', { status: 200 }))
        await addVaultMcp({ name: 'DeepWiki', url: 'https://mcp.deepwiki.com/mcp' })
        vi.mocked(fetchPublic).mockRejectedValueOnce(new Error('timeout'))
        await addVaultMcp({ name: 'Down', url: 'https://down.acme.test/mcp' })
        for (const [, input] of vi.mocked(createVaultItem).mock.calls) {
            expect(input).not.toHaveProperty('status')
            expect(input).toHaveProperty('oauth')
        }
    })

    it('never dials a server that carries its own key, nor a command', async () => {
        await addVaultMcp({ name: 'Company docs', url: 'https://docs.acme.test/mcp', headers: [{ name: 'Authorization', value: 'Bearer abc' }] })
        await addVaultMcp({ name: 'Local files', command: 'npx', args: ['-y', 'files-mcp'] })
        expect(fetchPublic).not.toHaveBeenCalled()
    })

    it("keeps a command's environment secrets in the entry's variables too", async () => {
        await addVaultMcp({ name: 'github', command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'], env: [{ name: 'GITHUB_PERSONAL_ACCESS_TOKEN', value: 'ghp_secret' }] })
        const input = vi.mocked(createVaultItem).mock.calls[0][1]
        expect(input.env).toEqual({ VAULT_GITHUB_GITHUB_PERSONAL_ACCESS_TOKEN: 'ghp_secret' })
        expect(input.mcpServers).toEqual([
            { name: 'github', command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'], headers: {}, env: { GITHUB_PERSONAL_ACCESS_TOKEN: '${VAULT_GITHUB_GITHUB_PERSONAL_ACCESS_TOKEN}' } },
        ])
        expect(JSON.stringify(input.mcpServers)).not.toContain('ghp_secret')
    })

    it('keeps a transport the pasted config declared', async () => {
        await addVaultMcp({ name: 'sentry', url: 'https://mcp.sentry.dev/events', transport: 'sse' })
        expect(vi.mocked(createVaultItem).mock.calls[0][1].mcpServers).toEqual([{ name: 'sentry', url: 'https://mcp.sentry.dev/events', transport: 'sse', headers: {} }])
    })

    it('needs exactly one of an address and a command', async () => {
        await expect(addVaultMcp({ name: 'x' })).rejects.toMatchObject({ code: 'vaultMcpTarget' })
        await expect(addVaultMcp({ name: 'x', url: 'https://a.test', command: 'npx' })).rejects.toMatchObject({ code: 'vaultMcpTarget' })
        expect(createVaultItem).not.toHaveBeenCalled()
    })

    it('takes back a server nobody answers at, naming its address', async () => {
        vi.mocked(getVaultItemMcpStatuses).mockResolvedValueOnce([{ name: 'acme-crm', status: 'error', transport: 'http', toolCount: 0, error: 'fetch failed (ENOTFOUND)' }])
        await expect(addVaultMcp({ name: 'Acme CRM', url: 'https://mcp.acme-crm.test/sse', headers: [{ name: 'Authorization', value: 'Bearer abc' }] })).rejects.toMatchObject({ code: 'serviceUnreachable', params: { name: 'Acme CRM', host: 'mcp.acme-crm.test' } })
        expect(deleteVaultItem).toHaveBeenCalledWith({}, 'new')
    })

    it('takes back a server whose Cloudflare challenges Rerun, saying it blocks Rerun rather than blaming a key', async () => {
        vi.mocked(fetchPublic).mockResolvedValueOnce(new Response('<title>Just a moment...</title>', { status: 403, headers: { 'cf-mitigated': 'challenge' } }))
        vi.mocked(getVaultItemMcpStatuses).mockResolvedValueOnce([{ name: 'intermak', status: 'error', transport: 'http', toolCount: 0, error: 'Streamable HTTP error: Error POSTing to endpoint: <!DOCTYPE html><html lang="en-US"><head><title>Just a moment...</title></head></html> (HTTP 403)' }])
        await expect(addVaultMcp({ name: 'Intermak', url: 'https://intermak.net/wp-json/akiso-yz-mcp/v1/public' })).rejects.toMatchObject({ code: 'serviceBlocked', params: { name: 'Intermak', host: 'intermak.net' } })
        expect(deleteVaultItem).toHaveBeenCalledWith({}, 'new')
    })

    it('answers the tools of a server that passes the test', async () => {
        vi.mocked(getVaultItemMcpStatuses).mockResolvedValueOnce([{ name: 'acme-crm', status: 'connected', transport: 'http', toolCount: 9 }])
        await expect(addTestedVaultMcp({ name: 'Acme CRM', url: 'https://mcp.acme-crm.test/mcp', headers: [{ name: 'Authorization', value: 'Bearer abc' }] })).resolves.toMatchObject({ test: { outcome: 'passed', host: 'mcp.acme-crm.test', toolCount: 9 } })
    })

    it('refuses a masked header before the entry exists, and never dials a server waiting on its sign-in', async () => {
        await expect(addVaultMcp({ name: 'Acme CRM', url: 'https://mcp.acme-crm.test/mcp', headers: [{ name: 'Authorization', value: 'Bearer ••••abcd' }] })).rejects.toMatchObject({ code: 'serviceKeyMasked' })
        expect(createVaultItem).not.toHaveBeenCalled()
        vi.mocked(fetchPublic).mockResolvedValueOnce(new Response(null, { status: 401 }))
        await addVaultMcp({ name: 'Canva', url: 'https://api.canva.com/connect/v1/mcp' })
        expect(getVaultItemMcpStatuses).not.toHaveBeenCalled()
    })

    // RER-1015: a key in the address went to the config in clear, and the server was probed for OAuth first.
    it('keeps a key of the address in the variables, names it in the address and never tries a sign-in', async () => {
        await addVaultMcp({ name: 'Company docs', url: 'https://docs.acme.test/mcp?team=7#top', query: [{ name: 'api_key', value: 'k-123' }] })
        const input = vi.mocked(createVaultItem).mock.calls[0][1]
        expect(input.env).toEqual({ VAULT_COMPANY_DOCS_API_KEY: 'k-123' })
        expect(input.mcpServers).toEqual([{ name: 'company-docs', url: 'https://docs.acme.test/mcp?team=7&api_key=${VAULT_COMPANY_DOCS_API_KEY}#top', headers: {} }])
        expect(input).not.toHaveProperty('oauth')
        expect(JSON.stringify(input.mcpServers)).not.toContain('k-123')
        expect(fetchPublic).not.toHaveBeenCalled()
        await addVaultMcp({ name: 'Bare', url: 'https://bare.acme.test/mcp', query: [{ name: 'key', value: 'k' }] })
        expect(vi.mocked(createVaultItem).mock.calls[1][1].mcpServers).toEqual([expect.objectContaining({ url: 'https://bare.acme.test/mcp?key=${VAULT_BARE_KEY}' })])
    })

    // RER-1015: the engine writes the variable into the address as it is, so `+` or `&` would reach the server changed.
    it('keeps a key of the address encoded, the address unchanged', async () => {
        await addVaultMcp({ name: 'Company docs', url: 'https://docs.acme.test/mcp', query: [{ name: 'api_key', value: 'a+b&c#d%' }] })
        const input = vi.mocked(createVaultItem).mock.calls[0][1]
        expect(input.env).toEqual({ VAULT_COMPANY_DOCS_API_KEY: 'a%2Bb%26c%23d%25' })
        expect(input.mcpServers).toEqual([expect.objectContaining({ url: 'https://docs.acme.test/mcp?api_key=${VAULT_COMPANY_DOCS_API_KEY}' })])
    })

    it('never offers a sign-in to an address that already reads a variable', async () => {
        await addVaultMcp({ name: 'Typed', url: 'https://typed.acme.test/mcp?token=${MY_TOKEN}' })
        expect(vi.mocked(createVaultItem).mock.calls[0][1]).not.toHaveProperty('oauth')
        expect(fetchPublic).not.toHaveBeenCalled()
    })

    it('refuses a masked key of the address', async () => {
        await expect(addVaultMcp({ name: 'Acme CRM', url: 'https://mcp.acme-crm.test/mcp', query: [{ name: 'api_key', value: '••••abcd' }] })).rejects.toMatchObject({ code: 'serviceKeyMasked' })
        expect(createVaultItem).not.toHaveBeenCalled()
    })

    it('reads a 401 to a key as that key refused', async () => {
        vi.mocked(getVaultItemMcpStatuses).mockResolvedValueOnce([{ name: 'acme-crm', status: 'needs_auth', transport: 'http', toolCount: 0, error: 'Unauthorized (HTTP 401)' }])
        await expect(addVaultMcp({ name: 'Acme CRM', url: 'https://mcp.acme-crm.test/mcp', query: [{ name: 'api_key', value: 'wrong' }] })).rejects.toMatchObject({ code: 'serviceKeyRejected' })
        expect(deleteVaultItem).toHaveBeenCalledWith({}, 'new')
    })

    // RER-1015: a server reached with no key at all read as "refused this key" and was taken back.
    it('keeps a server called without a key that turns the call away, waiting on its sign-in', async () => {
        vi.mocked(fetchPublic).mockResolvedValueOnce(new Response(null, { status: 405 }))
        vi.mocked(getVaultItemMcpStatuses).mockResolvedValueOnce([{ name: 'acme-crm', status: 'needs_auth', transport: 'http', toolCount: 0, error: 'Unauthorized (HTTP 401)' }])
        vi.mocked(patchVaultItem).mockResolvedValueOnce({ id: 'new', status: 'needs_auth' } as never)
        await expect(addTestedVaultMcp({ name: 'Acme CRM', url: 'https://mcp.acme-crm.test/mcp' })).resolves.toMatchObject({ item: { status: 'needs_auth' }, test: null })
        expect(patchVaultItem).toHaveBeenCalledWith({}, 'new', { status: 'needs_auth' })
        expect(deleteVaultItem).not.toHaveBeenCalled()
    })

    it('takes any character in a variable of a command, which never travels in a header', async () => {
        await addVaultMcp({ name: 'Local DB', command: 'npx', args: ['db-mcp'], env: [{ name: 'DB_PASSWORD', value: 'mot€passe-数据库' }] })
        expect(createVaultItem).toHaveBeenCalledWith({}, expect.objectContaining({ kind: 'mcp', env: { VAULT_LOCAL_DB_DB_PASSWORD: 'mot€passe-数据库' } }))
    })

    it('names a server after the entry, within what a server name may hold', () => {
        expect(vaultServerName('Company Docs (prod)')).toBe('company-docs-prod')
        expect(vaultServerName('!!!')).toBe('mcp')
        expect(vaultServerName('x'.repeat(100))).toHaveLength(64)
    })
})

// RER-317: the Vault's own form saved Shopify without asking the store, so an app not installed on it showed as connected.
describe('Shopify with a Client ID and secret, from the Vault', () => {
    const SHOPIFY = serviceManifestSchema.parse({
        slug: 'shopify',
        name: 'Shopify',
        authMethods: [
            {
                id: 'client_credentials',
                label: 'Client ID and secret',
                kind: 'stdio',
                inputs: [
                    { key: 'SHOPIFY_CLIENT_ID', type: 'text', label: 'Client ID', required: true },
                    { key: 'SHOPIFY_CLIENT_SECRET', type: 'password', label: 'Client secret', secret: true, required: true },
                    { key: 'MYSHOPIFY_DOMAIN', type: 'text', label: 'Store domain', required: true },
                ],
                mcpServers: [{ name: 'shopify', command: 'npx', args: ['-y', 'cob-shopify-mcp', 'start'], env: { SHOPIFY_CLIENT_ID: '${input.SHOPIFY_CLIENT_ID}', SHOPIFY_CLIENT_SECRET: '${input.SHOPIFY_CLIENT_SECRET}', SHOPIFY_STORE_DOMAIN: '${input.MYSHOPIFY_DOMAIN}' } }],
            },
        ],
    })
    const CREDENTIALS = { SHOPIFY_CLIENT_ID: 'client-id', SHOPIFY_CLIENT_SECRET: 'shpss_secret', MYSHOPIFY_DOMAIN: 'https://Walking-Store.myshopify.com/' }
    const notInstalled = () => vi.mocked(fetchPublic).mockResolvedValue(new Response('Oauth error app_not_installed: The application is not installed on this shop.', { status: 400 }))

    beforeEach(() => {
        vi.mocked(loadManifest).mockResolvedValue(SHOPIFY)
        vi.mocked(toAuthMethodSummaries).mockReturnValue([])
        vi.mocked(listVaultItems).mockResolvedValue([])
    })

    it('refuses an app not installed on the store and adds nothing', async () => {
        notInstalled()

        await expect(addVaultService({ slug: 'shopify', values: CREDENTIALS, authMethodId: 'client_credentials', agentIds: ['alice'] })).rejects.toMatchObject({ code: 'shopifyAppNotInstalled', params: { domain: 'walking-store.myshopify.com' } })
        expect(createVaultItem).not.toHaveBeenCalled()
    })

    it('refuses it when the entry is configured again, and leaves the entry as it was', async () => {
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'shop', kind: 'service', slug: 'shopify', authMethodId: 'client_credentials' } as never)
        notInstalled()

        await expect(reconfigureVaultService('shop', CREDENTIALS, 'client_credentials')).rejects.toMatchObject({ code: 'shopifyAppNotInstalled' })
        expect(updateVaultItemEnv).not.toHaveBeenCalled()
    })

    it('saves the store domain the way it was checked', async () => {
        vi.mocked(fetchPublic).mockResolvedValue(new Response(JSON.stringify({ access_token: 'shpat_x' }), { status: 200 }))

        await addVaultService({ slug: 'shopify', values: CREDENTIALS, authMethodId: 'client_credentials' })

        expect(vi.mocked(createVaultItem).mock.calls[0][1].config).toMatchObject({ MYSHOPIFY_DOMAIN: 'walking-store.myshopify.com' })
    })
})

describe('an app only the team turns on', () => {
    const locked = (activatedIn: number[]) => void withServiceRole(fakeSupabase(tableResolver({ services: [{ ...GMAIL, team_activation: true }], service_activations: activatedIn.map(workspace_id => ({ service_slug: 'gmail', workspace_id })) })))

    beforeEach(() => {
        vi.stubEnv('COMPOSIO_API_KEY', 'key')
        vi.mocked(loadManifest).mockResolvedValue(serviceManifestSchema.parse(GMAIL.manifest))
        vi.mocked(toAuthMethodSummaries).mockImplementation(manifest => manifest.authMethods.map(method => ({ id: method.id, label: method.label, kind: method.kind, recommended: method.recommended, inputs: method.inputs, requiresSecrets: false })))
        vi.mocked(listVaultItems).mockResolvedValue([])
        vi.mocked(paidAppFlags).mockResolvedValue({ linkedin: true, whatsapp: true })
        offered([GMAIL])
    })

    afterEach(() => vi.unstubAllEnvs())

    it('stays in the catalogue of the Vault, marked, and adds nothing', async () => {
        locked([])
        expect((await vaultCatalog(7, { query: 'gmail' }))[0]).toMatchObject({ slug: 'gmail', needsTeamActivation: true })
        await expect(addVaultService({ slug: 'gmail' })).rejects.toMatchObject({ code: 'appNeedsTeamActivation' })
        expect(createVaultItem).not.toHaveBeenCalled()
    })

    it('leaves an entry as it is rather than configuring it again', async () => {
        locked([])
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-1', kind: 'service', slug: 'gmail', authMethodId: 'composio', envKeys: [] } as never)
        await expect(reconfigureVaultService('item-1', {}, undefined)).rejects.toMatchObject({ code: 'appNeedsTeamActivation' })
        expect(patchVaultItem).not.toHaveBeenCalled()
    })

    it('connects as any other once the team turned it on', async () => {
        locked([7])
        expect((await vaultCatalog(7, { query: 'gmail' }))[0].needsTeamActivation).toBeFalsy()
        await expect(addVaultService({ slug: 'gmail' })).resolves.toMatchObject({ status: 'needs_auth' })
    })
})
