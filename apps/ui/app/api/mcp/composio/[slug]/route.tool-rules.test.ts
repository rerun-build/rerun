// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { actingAs, context, request, resetComposioRoute } from './route.harness'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { loadManifest } from '@/app/api/_services/services.service'
import { composioUserId, executeTool, listToolkitTools } from '@/lib/composio/client'
import { serviceManifestSchema } from '@/lib/services/manifest'
import { POST } from './route'

beforeEach(() => {
    resetComposioRoute()
})

describe('POST /api/mcp/composio/[slug]: the rule a tool carries for every coworker', () => {
    describe('the conversion actions of Google Ads', () => {
        const googleAds = serviceManifestSchema.parse({
            slug: 'google-ads',
            name: 'Google Ads',
            authMethods: [{ id: 'composio', kind: 'composio', composio: { toolkit: 'googleads', authConfigId: 'ac_1', allowedTools: ['GOOGLEADS_SEARCH_GAQL', 'GOOGLEADS_MUTATE_CONVERSION_ACTIONS'] } }],
        })
        const mutate = (operations: unknown[]) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'GOOGLEADS_MUTATE_CONVERSION_ACTIONS', arguments: { customer_id: '7994573397', operations } } })

        beforeEach(() => vi.mocked(loadManifest).mockResolvedValue(googleAds))

        it('tells every coworker, with the tool, to ask before changing one and never to create one', async () => {
            vi.mocked(listToolkitTools).mockResolvedValue([
                { slug: 'GOOGLEADS_SEARCH_GAQL', name: 'Search', description: 'Run one page of a GAQL search.', inputParameters: {} },
                { slug: 'GOOGLEADS_MUTATE_CONVERSION_ACTIONS', name: 'Mutate', description: 'Create, update, or remove conversion actions.', inputParameters: {} },
            ])

            const body = await (await POST(request({ jsonrpc: '2.0', id: 2, method: 'tools/list' }), context('google-ads'))).json()

            const [search, conversions] = body.result.tools
            expect(search.description).toBe('Run one page of a GAQL search.')
            expect(conversions.description).toMatch(/^Create, update, or remove conversion actions\. /)
            expect(conversions.description).toContain('never create one')
            expect(conversions.description).toContain('call request_approval with one approval per action')
            expect(conversions.description).toContain('confirm it a second time')
        })

        it('refuses to create a conversion action before Google Ads is called', async () => {
            const result = (await (await POST(request(mutate([{ update: { resource_name: 'customers/7994573397/conversionActions/1', primary_for_goal: false } }, { create: { name: 'Lead' } }])), context('google-ads'))).json()).result

            expect(result.isError).toBe(true)
            expect(JSON.parse(result.content[0].text).error).toContain('Nothing was created')
            expect(executeTool).not.toHaveBeenCalled()
        })

        it('changes an existing conversion action', async () => {
            const operations = [{ update: { resource_name: 'customers/7994573397/conversionActions/1', primary_for_goal: false }, update_mask: 'primary_for_goal' }]

            await POST(request(mutate(operations)), context('google-ads'))

            expect(executeTool).toHaveBeenCalledWith('rerun', 'GOOGLEADS_MUTATE_CONVERSION_ACTIONS', actingAs(composioUserId('agent-own')), { customer_id: '7994573397', operations })
        })
    })

    // A coworker that installed Zoho Books before RER-1414 keeps a skill saying estimates cannot be created.
    it('tells every coworker, with the tool, how to create a Zoho Books estimate', async () => {
        vi.mocked(loadManifest).mockResolvedValue(
            serviceManifestSchema.parse({
                slug: 'zoho-books',
                name: 'Zoho Books',
                authMethods: [{ id: 'composio', kind: 'composio', composio: { toolkit: 'zoho_books', authConfigId: 'ac_1', allowedTools: ['ZOHO_BOOKS_GET_ESTIMATE', 'ZOHO_BOOKS_CREATE_ESTIMATE'] } }],
            }),
        )
        vi.mocked(listToolkitTools).mockResolvedValue([
            { slug: 'ZOHO_BOOKS_GET_ESTIMATE', name: 'Get', description: 'Get an estimate.', inputParameters: {} },
            { slug: 'ZOHO_BOOKS_CREATE_ESTIMATE', name: 'Create', description: 'Create a draft estimate or quote for a Zoho Books customer.', inputParameters: {} },
        ])

        const body = await (await POST(request({ jsonrpc: '2.0', id: 2, method: 'tools/list' }), context('zoho-books'))).json()

        const [get, create] = body.result.tools
        expect(get.description).toBe('Get an estimate.')
        expect(create.description).toMatch(/^Create a draft estimate or quote for a Zoho Books customer\. /)
        expect(create.description).toContain('nothing is sent')
        expect(create.description).toContain('This replaces any line of your Zoho Books skill saying estimates cannot be created.')
        expect(create.description).toContain('filtered by `account_id`')
    })

    // A coworker installed between RER-1413 and RER-1539 keeps a skill that marks and unmarks Key Events.
    it('tells every coworker, with the tool, that Google Analytics Key Events are read-only', async () => {
        vi.mocked(loadManifest).mockResolvedValue(
            serviceManifestSchema.parse({
                slug: 'google-analytics',
                name: 'Google Analytics',
                authMethods: [{ id: 'composio', kind: 'composio', composio: { toolkit: 'google_analytics', authConfigId: 'ac_1', allowedTools: ['GOOGLE_ANALYTICS_RUN_REPORT', 'GOOGLE_ANALYTICS_LIST_KEY_EVENTS'] } }],
            }),
        )
        vi.mocked(listToolkitTools).mockResolvedValue([
            { slug: 'GOOGLE_ANALYTICS_RUN_REPORT', name: 'Report', description: 'Run a GA4 report.', inputParameters: {} },
            { slug: 'GOOGLE_ANALYTICS_LIST_KEY_EVENTS', name: 'List', description: 'List key event definitions.', inputParameters: {} },
        ])

        const body = await (await POST(request({ jsonrpc: '2.0', id: 2, method: 'tools/list' }), context('google-analytics'))).json()

        const [report, keyEvents] = body.result.tools
        expect(report.description).toBe('Run a GA4 report.')
        expect(keyEvents.description).toMatch(/^List key event definitions\. /)
        expect(keyEvents.description).toContain('Key Events are read-only')
        expect(keyEvents.description).toContain('this replaces any line of your Google Analytics skill')
    })

    // A coworker that installed Canva before RER-1942 keeps a skill that only imports from a public URL.
    it('tells every coworker, with the tools, to send a workspace file to Canva by its path', async () => {
        const allowedTools = ['CANVA_CREATE_DESIGN_IMPORT_JOB', 'CANVA_CREATE_ASSET_UPLOAD_JOB', 'CANVA_POST_URL_IMPORTS', 'CANVA_CREATE_URL_ASSET_UPLOAD_JOB']
        vi.mocked(loadManifest).mockResolvedValue(serviceManifestSchema.parse({ slug: 'canva', name: 'Canva', authMethods: [{ id: 'composio', kind: 'composio', composio: { toolkit: 'canva', authConfigId: 'ac_1', allowedTools } }] }))
        const file = { type: 'object', properties: { name: { type: 'string' }, s3key: { type: 'string' }, mimetype: { type: 'string' } }, file_uploadable: true }
        vi.mocked(listToolkitTools).mockResolvedValue(allowedTools.map(slug => ({ slug, name: slug, description: 'Starts a job.', inputParameters: slug.includes('URL') ? {} : { type: 'object', properties: { file } } })))

        const body = await (await POST(request({ jsonrpc: '2.0', id: 2, method: 'tools/list' }), context('canva'))).json()

        const [importFile, uploadAsset, importUrl, uploadUrl] = body.result.tools
        for (const tool of [importFile, uploadAsset]) {
            expect(tool.inputSchema.properties.file.type).toBe('string')
            expect(tool.description).toContain('this replaces any line of your Canva skill about importing from a public URL')
        }
        expect(importUrl.description).toContain('goes through CANVA_CREATE_DESIGN_IMPORT_JOB, never through a public link')
        expect(uploadUrl.description).toContain('goes through CANVA_CREATE_ASSET_UPLOAD_JOB, never through a public link')
    })
})
