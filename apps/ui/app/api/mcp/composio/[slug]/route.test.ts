// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { actingAs, context, eqValue, FOREIGN_COWORKER, manifest, MIGRATED_COWORKER, pinnedAccountOf, request, resetComposioRoute, toolCall, WORKSPACE_ID } from './route.harness'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { loadManifest } from '@/app/api/_services/services.service'
import { authenticateEngineToken, getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { ComposioApiError, composioUserId, composioVaultOwnUserId, executeTool, getConnectedAccount, listToolkitTools, uploadComposioFile } from '@/lib/composio/client'
import { fetchRawFile } from '@/lib/engine/client'
import { readRegistry, type RegistryEntry, upsertRegistryEntry } from '@/lib/services/registry'
import type { EngineConnection } from '@/lib/engine/types'
import { serviceManifestSchema } from '@/lib/services/manifest'
import type { FakeSupabase } from '@/test/supabase-fake'
import { POST } from './route'
import { getVaultItem, patchVaultItem } from '@/lib/engine/vault-client'
import { alertLostVaultEntry } from '@/app/api/_services/vault-alert.service'

describe('POST /api/mcp/composio/[slug]', () => {
    let db: FakeSupabase

    beforeEach(() => {
        db = resetComposioRoute()
    })

    it('answers 401 without an engine key and loads no manifest', async () => {
        const response = await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-key': '' }), context())

        expect(response.status).toBe(401)
        expect(loadManifest).not.toHaveBeenCalled()
        expect(executeTool).not.toHaveBeenCalled()
    })

    it('answers 401 with an engine key that names no machine', async () => {
        const response = await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-key': 'forged-key' }), context())

        expect(response.status).toBe(401)
        expect(authenticateEngineToken).toHaveBeenCalledWith('forged-key')
        expect(executeTool).not.toHaveBeenCalled()
    })

    it('answers 404 for a slug the catalog does not know', async () => {
        vi.mocked(loadManifest).mockResolvedValue(null)

        const response = await POST(request(toolCall('GMAIL_SEND_EMAIL')), context('nope'))

        expect(response.status).toBe(404)
        expect(loadManifest).toHaveBeenCalledWith('nope')
    })

    it('answers 404 for a service that is not connected through Composio', async () => {
        vi.mocked(loadManifest).mockResolvedValue(serviceManifestSchema.parse({ slug: 'linear', name: 'Linear', authMethods: [{ id: 'key', kind: 'key' }] }))

        const response = await POST(request(toolCall('LINEAR_CREATE_ISSUE')), context('linear'))

        expect(response.status).toBe(404)
    })

    it('refuses a tool outside allowedTools with -32601 before touching the agent or Composio', async () => {
        const response = await POST(request(toolCall('GMAIL_DELETE_EVERYTHING')), context())

        expect(await response.json()).toEqual({ jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'Unknown tool: GMAIL_DELETE_EVERYTHING' } })
        expect(db.chainsOn('agents')).toHaveLength(0)
        expect(executeTool).not.toHaveBeenCalled()
    })

    it('lists only the allowed tools of the toolkit', async () => {
        vi.mocked(listToolkitTools).mockResolvedValue([
            { slug: 'GMAIL_SEND_EMAIL', name: 'Send', description: 'Send an email', inputParameters: {} },
            { slug: 'GMAIL_DELETE_EVERYTHING', name: 'Delete', description: 'Delete all mail', inputParameters: {} },
        ])

        const response = await POST(request({ jsonrpc: '2.0', id: 2, method: 'tools/list' }), context())

        const body = await response.json()
        expect(body.result.tools.map((tool: { name: string }) => tool.name)).toEqual(['GMAIL_SEND_EMAIL'])
    })

    it('refuses an engine agent of another workspace', async () => {
        const response = await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-agent': 'engine-foreign' }), context())

        expect(await response.json()).toMatchObject({ error: { code: -32603, message: 'Coworker does not belong to the authenticated workspace' } })
        expect(eqValue(db.chainsOn('agents')[0], 'workspace_id')).toBe(WORKSPACE_ID)
        expect(executeTool).not.toHaveBeenCalled()
    })

    it('refuses a tool call that names no engine agent', async () => {
        const response = await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-agent': '' }), context())

        expect(await response.json()).toMatchObject({ error: { code: -32603 } })
        expect(db.chainsOn('agents')).toHaveLength(0)
        expect(executeTool).not.toHaveBeenCalled()
    })

    it('runs the tool as the Composio user derived from the agent resolved in the workspace', async () => {
        const response = await POST(request(toolCall('GMAIL_SEND_EMAIL')), context())

        expect(await response.json()).toMatchObject({ result: { structuredContent: { id: 'msg-1' } } })
        expect(executeTool).toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', actingAs(composioUserId('agent-own')), { to: 'a@b.c' })
    })

    it('runs the tool as the Composio user of the instance named by x-rerun-instance', async () => {
        await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-instance': 'k3x9ab' }), context())

        expect(executeTool).toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', actingAs(composioUserId('agent-own', 'k3x9ab')), { to: 'a@b.c' })
        expect(composioUserId('agent-own', 'k3x9ab')).toBe(`${composioUserId('agent-own')}_k3x9ab`)
    })

    it('answers 400 to a malformed instance id rather than acting as the base account', async () => {
        const response = await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-instance': '../other' }), context())

        expect(response.status).toBe(400)
        expect(executeTool).not.toHaveBeenCalled()
    })

    describe('an email sent from a chosen address', () => {
        const SEND_AS = { sendAs: [{ sendAsEmail: 'hello@sprout.test', isPrimary: true }, { sendAsEmail: 'orders@sprout.test', verificationStatus: 'accepted' }] }

        function sendFrom(from: string) {
            return { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'GMAIL_SEND_EMAIL', arguments: { recipient_email: 'a@b.c', from_email: from } } }
        }

        beforeEach(() => {
            vi.mocked(executeTool).mockImplementation(async (_project, tool) => (tool === 'GMAIL_LIST_SEND_AS' ? { successful: true, data: SEND_AS, error: null } : { successful: true, data: { id: 'msg-1' }, error: null }))
        })

        it('sends from a verified alias of the account', async () => {
            const response = await POST(request(sendFrom('orders@sprout.test')), context())

            expect(await response.json()).toMatchObject({ result: { structuredContent: { id: 'msg-1' } } })
            expect(executeTool).toHaveBeenCalledWith('rerun', 'GMAIL_LIST_SEND_AS', actingAs(composioUserId('agent-own')), { user_id: 'me' })
            expect(executeTool).toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', actingAs(composioUserId('agent-own')), { recipient_email: 'a@b.c', from_email: 'orders@sprout.test' })
        })

        it('refuses an address the account cannot send as, and sends nothing', async () => {
            const response = await POST(request(sendFrom('press@sprout.test')), context())

            const body = await response.json()
            expect(body.result.isError).toBe(true)
            expect(JSON.parse(body.result.content[0].text).error).toContain('Send from one of: hello@sprout.test, orders@sprout.test.')
            expect(executeTool).not.toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', expect.anything(), expect.anything())
        })

        it('answers a listing that fails as the send itself would have failed', async () => {
            vi.mocked(executeTool).mockResolvedValue({ successful: false, data: null, error: 'Rate limit reached' })

            const response = await POST(request(sendFrom('orders@sprout.test')), context())

            expect(JSON.parse((await response.json()).result.content[0].text)).toEqual({ error: 'Rate limit reached' })
            expect(executeTool).toHaveBeenCalledTimes(1)
        })

        it('lists nothing for an email sent from the default address', async () => {
            await POST(request(toolCall('GMAIL_SEND_EMAIL')), context())

            expect(executeTool).toHaveBeenCalledTimes(1)
            expect(executeTool).toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', actingAs(composioUserId('agent-own')), { to: 'a@b.c' })
        })
    })

    it.each([
        [{ http_error: '429 Client Error: Too Many Requests for url: https://oauth.reddit.com/search.json?q=Aftershock', message: '', status_code: 429 }, 'Gmail is rate limiting requests (HTTP 429). Wait a few minutes, then retry with fewer calls at once.'],
        [{ status_code: 500, http_error: '500 Server Error for url: https://api.example.com/v1/items?key=secret' }, 'Gmail answered HTTP 500: 500 Server Error for url: https://api.example.com'],
        [{ status_code: 404, http_error: '404 Client Error: Not Found for url: https://api.telegram.org/bot123:SECRET/sendMessage' }, 'Gmail answered HTTP 404: 404 Client Error: Not Found for url: https://api.telegram.org'],
    ])('names the HTTP status Composio leaves out of an empty error (RER-959): %j', async (data, error) => {
        vi.mocked(executeTool).mockResolvedValue({ successful: false, error: '', data })
        const body = await (await POST(request(toolCall('GMAIL_LIST_THREADS')), context())).json()
        expect(body.result.isError).toBe(true)
        expect(JSON.parse(body.result.content[0].text)).toEqual({ error })
    })

    describe('a call Composio itself refuses', () => {
        const refusedWith = async (status: number, detail: string) => {
            vi.spyOn(console, 'error').mockImplementation(() => {})
            vi.mocked(executeTool).mockRejectedValue(new ComposioApiError(status, `Composio POST /tools/execute/GMAIL_LIST_THREADS failed (${status}): ${detail}`))
            const { result } = await (await POST(request(toolCall('GMAIL_LIST_THREADS')), context())).json()
            expect(result.isError).toBe(true)
            return JSON.parse(result.content[0].text).error
        }

        it.each([
            ['in its usual words', '{"error":{"message":"The tool response payload is too large. Please reduce the amount of data requested — for example, use pagination, apply filters, limit the number of results, or request specific fields instead of full objects.","code":1613,"slug":"Upstream_PayloadTooLarge","status":413'],
            ['in other words, under the same slug', '{"error":{"message":"Tool output exceeds the maximum size.","code":1613,"slug":"Upstream_PayloadTooLarge","status":413'],
        ])('tells the coworker to ask for less when Composio says %s that the answer is too large, never that the app is down (RER-2128)', async (_wording, detail) => {
            expect(await refusedWith(413, detail)).toBe(
                "Gmail's answer is too large to come back. Gmail works, and the same call will fail again: ask for less, with fewer results per call and then the next page, a narrower search, or without the full content. If this call changes something, it may have gone through: check before you repeat it.",
            )
        })

        it.each([
            [503, 'Service Unavailable'],
            [413, 'Request Entity Too Large'],
        ])('still says the app is unavailable on a %i that is not about the answer: %s', async (status, detail) => {
            expect(await refusedWith(status, detail)).toBe('Gmail is temporarily unavailable. Try again later.')
        })
    })

    // Composio sends the Customer ID typed when Google Ads was connected as the login-customer-id of every
    // call, so a connection reads that account and its sub-accounts only (RER-1165).
    describe('a Google Ads account the connection does not reach', () => {
        const googleAds = serviceManifestSchema.parse({
            slug: 'google-ads',
            name: 'Google Ads',
            authMethods: [{ id: 'composio', kind: 'composio', composio: { toolkit: 'googleads', authConfigId: 'ac_1', allowedTools: ['GOOGLEADS_SEARCH_GAQL'] } }],
        })
        const googleError = (errorCode: Record<string, string>, message: string) =>
            JSON.stringify({ error: { code: 403, message: 'The caller does not have permission', status: 'PERMISSION_DENIED', details: [{ '@type': 'type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure', errors: [{ errorCode, message }] }] } })
        const managerRefusal = googleError(
            { authorizationError: 'USER_PERMISSION_DENIED' },
            "User doesn't have permission to access customer. Note: If you're accessing a client customer, the manager's customer id must be set in the 'login-customer-id' header.",
        )
        const search = (args: Record<string, unknown>) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'GOOGLEADS_SEARCH_GAQL', arguments: args } })

        async function errorOf(body: unknown, toolkitManifest = googleAds): Promise<string> {
            vi.mocked(loadManifest).mockResolvedValue(toolkitManifest)
            const result = (await (await POST(request(body), context(toolkitManifest.slug))).json()).result
            expect(result.isError).toBe(true)
            return JSON.parse(result.content[0].text).error
        }

        it('tells the coworker to have Google Ads reconnected with the manager account ID', async () => {
            vi.mocked(executeTool).mockResolvedValue({ successful: false, data: null, error: managerRefusal })

            const error = await errorOf(search({ customer_id: '7994573397', query: 'SELECT customer.id FROM customer' }))

            expect(error).toContain('Google Ads refused account 7994573397')
            expect(error).toContain('only when this Google login opens it directly')
            expect(error).toContain("enter the manager (MCC) account's ID as Customer ID")
            expect(error).toContain('Never ask them to add a login to each client account')
            expect(error).not.toContain('login-customer-id')
            expect(upsertRegistryEntry).not.toHaveBeenCalled()
            expect(patchVaultItem).not.toHaveBeenCalled()
        })

        it('points at the account entered at connection when the call targeted no customer_id', async () => {
            vi.mocked(executeTool).mockResolvedValue({ successful: false, data: null, error: managerRefusal })

            expect(await errorOf(search({ query: 'SELECT customer.id FROM customer' }))).toContain('Google Ads refused the account entered as Customer ID')
        })

        it('keeps any other Google Ads refusal as Google wrote it', async () => {
            const notEnabled = googleError({ authorizationError: 'CUSTOMER_NOT_ENABLED' }, "The customer account can't be accessed because it is not yet enabled or has been deactivated.")
            vi.mocked(executeTool).mockResolvedValue({ successful: false, data: null, error: notEnabled })

            expect(await errorOf(search({ customer_id: '7409338888' }))).toBe(notEnabled)
        })

        it('keeps the same refusal from another app as it came', async () => {
            vi.mocked(executeTool).mockResolvedValue({ successful: false, data: null, error: managerRefusal })

            expect(await errorOf(toolCall('GMAIL_LIST_THREADS'), manifest)).toBe(managerRefusal)
        })
    })

    describe('a Composio account that is not connected', () => {
        const NO_ACCOUNT = 'No connected account found for user local_agent_agent-own and toolkit gmail'
        const conn: EngineConnection = { baseUrl: 'https://box.test', apiKey: 'k' }

        function registryWith(entry: Partial<RegistryEntry>) {
            const gmail: RegistryEntry = { config: {}, mcpServers: ['gmail'], envKeys: [], skills: [], installedAt: '2026-10-16T08:30:21Z', status: 'needs_auth', composio: { toolkit: 'gmail', serverName: 'gmail' }, ...entry }
            vi.mocked(readRegistry).mockResolvedValue({ services: { gmail } })
            return gmail
        }

        async function errorText(response: Response): Promise<string> {
            const body = await response.json()
            expect(body.result.isError).toBe(true)
            return JSON.parse(body.result.content[0].text).error
        }

        beforeEach(() => {
            vi.mocked(getWorkspaceConnection).mockResolvedValue(conn)
            vi.mocked(executeTool).mockResolvedValue({ successful: false, data: null, error: NO_ACCOUNT })
            const holders: Record<string, string> = { ca_1: composioUserId('agent-own'), ca_2: composioUserId('agent-own', 'k3x9ab') }
            vi.mocked(getConnectedAccount).mockImplementation(async (_project, accountId) => ({ id: accountId, userId: holders[accountId] ?? '', authConfigId: 'ac_1', status: 'ACTIVE', toolkit: 'gmail' }))
        })

        it('tells the agent the app was never connected and to suggest it, leaving the registry alone', async () => {
            registryWith({ status: 'needs_auth' })

            const text = await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS')), context()))

            expect(text).toBe('Gmail is not connected yet. Call suggest_service with slug "gmail" so the user gets a Connect card, then end your turn.')
            expect(upsertRegistryEntry).not.toHaveBeenCalled()
            expect(executeTool).not.toHaveBeenCalled()
            expect(console.warn).toHaveBeenCalledWith('[composio:gmail] tools/call GMAIL_LIST_THREADS: not connected (never):', 'no account pinned by a finished sign-in')
        })

        it('leaves an active entry alone when only the provider says "expired", Composio giving no error', async () => {
            registryWith({ status: 'active', composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_1' } })
            vi.mocked(executeTool).mockResolvedValue({ successful: false, error: '', data: { status_code: 410, message: 'The invite link has expired' } })

            const text = await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS')), context()))

            expect(text).toBe('Gmail answered HTTP 410: The invite link has expired')
            expect(upsertRegistryEntry).not.toHaveBeenCalled()
        })

        // Composio's own wording of refusals the provider answered, as production logged them (RER-1679).
        it.each([
            [400, 'This page_token is no longer valid — the continuation cursor expired or was rejected by Microsoft Graph. Restart paging from the first page by omitting page_token.'],
            [404, '{"error":{"code":"MailboxNotEnabledForRESTAPI","message":"The mailbox is either inactive, soft-deleted, or is hosted on-premise."}}'],
            [403, "Unable to resolve the sender email address automatically. Retry GMAIL_SEND_EMAIL with the `from_email` parameter set to the connected account's primary email address."],
            [404, 'The requested document with id 1pLW was not found. Please make sure the document exists and the connected account has enough permissions to access it.'],
        ])('leaves an active entry alone when the provider answered %i, whatever its words', async (status, error) => {
            registryWith({ status: 'active', composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_1' } })
            vi.mocked(executeTool).mockResolvedValue({ successful: false, error, data: { message: error, status_code: status } })

            const text = await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS')), context()))

            expect(text).toBe(error)
            expect(upsertRegistryEntry).not.toHaveBeenCalled()
        })

        it('still sends an active entry back to needs_auth when the provider refused its token (401)', async () => {
            registryWith({ status: 'active', composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_1' } })
            vi.mocked(executeTool).mockResolvedValue({ successful: false, error: 'Token has been expired or revoked.', data: { status_code: 401 } })

            const text = await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS')), context()))

            expect(text).toMatch(/^Gmail's connection expired or was revoked\./)
            expect(upsertRegistryEntry).toHaveBeenCalledTimes(1)
        })

        it('tells the agent a connected account was lost and sends the entry back to needs_auth', async () => {
            const entry = registryWith({ status: 'active', composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_1', accountLabel: 'me@x.com' } })

            const text = await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS')), context()))

            expect(text).toBe('Gmail\'s connection expired or was revoked. Call suggest_service with slug "gmail" so the user gets a Connect card, then end your turn.')
            expect(upsertRegistryEntry).toHaveBeenCalledWith(conn, 'engine-own', 'gmail', { ...entry, status: 'needs_auth', composio: { toolkit: 'gmail', serverName: 'gmail' } })
        })

        it('sends the instance entry back to needs_auth, and still points suggest_service at the app', async () => {
            const extra: RegistryEntry = { config: {}, mcpServers: ['gmail-k3x9ab'], envKeys: [], skills: [], installedAt: '2026-10-16T08:30:21Z', status: 'active', instanceId: 'k3x9ab', label: 'ops@x.com', composio: { toolkit: 'gmail', serverName: 'gmail-k3x9ab', connectedAccountId: 'ca_2' } }
            const base = registryWith({ status: 'active', composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_1' } })
            vi.mocked(readRegistry).mockResolvedValue({ services: { gmail: base, 'gmail@k3x9ab': extra } })

            const text = await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS'), { 'x-rerun-instance': 'k3x9ab' }), context()))

            expect(text).toMatch(/^Gmail's connection expired or was revoked\. Call suggest_service with slug "gmail"/)
            expect(upsertRegistryEntry).toHaveBeenCalledTimes(1)
            expect(upsertRegistryEntry).toHaveBeenCalledWith(conn, 'engine-own', 'gmail@k3x9ab', { ...extra, status: 'needs_auth', composio: { toolkit: 'gmail', serverName: 'gmail-k3x9ab' } })
        })

        it('sorts a thrown not-connected 404 the same way, before mapping 404 to an unknown tool', async () => {
            registryWith({ status: 'active', composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_1' } })
            vi.mocked(executeTool).mockRejectedValue(new ComposioApiError(404, `Composio POST /tools/execute/GMAIL_LIST_THREADS failed (404): ${NO_ACCOUNT}`))

            const text = await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS')), context()))

            expect(text).toMatch(/^Gmail's connection expired or was revoked\. Call suggest_service with slug "gmail"/)
        })

        it('acts through no account while the registry cannot be read', async () => {
            vi.mocked(readRegistry).mockRejectedValue(new Error('box unreachable'))

            const text = await errorText(await POST(request(toolCall('GMAIL_LIST_THREADS')), context()))

            expect(text).toBe('Gmail is temporarily unavailable. Try again later.')
            expect(executeTool).not.toHaveBeenCalled()
            expect(upsertRegistryEntry).not.toHaveBeenCalled()
        })
    })

    describe('a server of a Vault entry', () => {
        const OWN_ACCOUNT = pinnedAccountOf(composioVaultOwnUserId(WORKSPACE_ID, 'item-1'))
        const entry = (over: Record<string, unknown> = {}) => ({ id: 'item-1', kind: 'service', slug: 'gmail', name: 'Gmail', status: 'active', agentIds: ['engine-own'], sharedWithAll: false, composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: OWN_ACCOUNT }, config: {}, mcpServers: [], skills: [], envKeys: [], tokens: [], createdBy: null, createdAt: '', updatedAt: '', ...over })

        beforeEach(() => {
            vi.mocked(getWorkspaceConnection).mockResolvedValue({ baseUrl: 'https://engine.test', apiKey: null } as EngineConnection)
        })

        // The foreman has no agent row: an entry it holds is the only account it ever acts as.
        it('serves the foreman through an entry it holds, and only through one', async () => {
            vi.mocked(getVaultItem).mockResolvedValue(entry({ agentIds: ['foreman'] }) as never)
            await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-vault-item': 'item-1', 'x-rerun-agent': 'foreman' }), context())
            expect(executeTool).toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', actingAs(composioVaultOwnUserId(WORKSPACE_ID, 'item-1')), { to: 'a@b.c' })

            vi.mocked(executeTool).mockClear()
            const bare = await (await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-agent': 'foreman' }), context())).json()
            expect(bare.error.message).toMatch(/does not hold/)
            vi.mocked(getVaultItem).mockResolvedValue(entry() as never)
            const notHeld = await (await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-vault-item': 'item-1', 'x-rerun-agent': 'foreman' }), context())).json()
            expect(notHeld.error.message).toMatch(/does not hold/)
            expect(executeTool).not.toHaveBeenCalled()
        })

        it("acts as the entry's own Composio account", async () => {
            vi.mocked(getVaultItem).mockResolvedValue(entry() as never)
            await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-vault-item': 'item-1' }), context())
            expect(executeTool).toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', actingAs(composioVaultOwnUserId(WORKSPACE_ID, 'item-1')), { to: 'a@b.c' })
            expect(composioVaultOwnUserId(WORKSPACE_ID, 'item-1')).toContain(`_vault_${WORKSPACE_ID}_`)
        })

        it('keeps the account a migrated entry was connected with, when its coworker is of the workspace', async () => {
            vi.mocked(getVaultItem).mockResolvedValue(entry({ composio: { toolkit: 'gmail', serverName: 'gmail', userId: composioUserId(MIGRATED_COWORKER), connectedAccountId: pinnedAccountOf(composioUserId(MIGRATED_COWORKER)) } }) as never)
            await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-vault-item': 'item-1' }), context())
            expect(executeTool).toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', actingAs(composioUserId(MIGRATED_COWORKER)), { to: 'a@b.c' })
        })

        it.each([
            ['a coworker of another workspace', composioUserId(FOREIGN_COWORKER)],
            ['an entry of another workspace', composioVaultOwnUserId(99, 'item-9')],
            ['a coworker in another namespace', `prod_agent_${MIGRATED_COWORKER}`],
        ])("acts as the entry's own account when the box names %s", async (_what, userId) => {
            vi.mocked(getVaultItem).mockResolvedValue(entry({ composio: { toolkit: 'gmail', serverName: 'gmail', userId, connectedAccountId: OWN_ACCOUNT } }) as never)
            await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-vault-item': 'item-1' }), context())
            expect(executeTool).toHaveBeenCalledTimes(1)
            expect(executeTool).toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', actingAs(composioVaultOwnUserId(WORKSPACE_ID, 'item-1')), { to: 'a@b.c' })
        })

        it('serves a coworker holding the entry through everyone, and refuses one that does not hold it', async () => {
            vi.mocked(getVaultItem).mockResolvedValue(entry({ agentIds: [], sharedWithAll: true }) as never)
            await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-vault-item': 'item-1' }), context())
            expect(executeTool).toHaveBeenCalledTimes(1)

            vi.mocked(getVaultItem).mockResolvedValue(entry({ agentIds: ['someone-else'] }) as never)
            const refused = await (await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-vault-item': 'item-1' }), context())).json()
            expect(refused.error.message).toMatch(/does not hold/)
            expect(executeTool).toHaveBeenCalledTimes(1)
        })

        it('refuses an entry of another app, or one the box no longer has', async () => {
            vi.mocked(getVaultItem).mockResolvedValue(entry({ composio: { toolkit: 'slack', serverName: 'slack' } }) as never)
            expect((await (await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-vault-item': 'item-1' }), context())).json()).error).toBeDefined()
            vi.mocked(getVaultItem).mockRejectedValue(new Error('404'))
            expect((await (await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-vault-item': 'gone' }), context())).json()).error).toBeDefined()
            expect(executeTool).not.toHaveBeenCalled()
        })

        it('sends an entry that lost its account back to its sign-in, for every coworker', async () => {
            vi.mocked(getVaultItem).mockResolvedValue(entry() as never)
            vi.mocked(executeTool).mockResolvedValue({ successful: false, data: null, error: 'No connected account found' })
            const body = await (await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-vault-item': 'item-1' }), context())).json()
            expect(body.result.content[0].text).toMatch(/expired or was revoked/)
            expect(patchVaultItem).toHaveBeenCalledWith(expect.anything(), 'item-1', { status: 'needs_auth' })
            expect(alertLostVaultEntry).toHaveBeenCalledWith(WORKSPACE_ID, 'item-1')
            expect(upsertRegistryEntry).not.toHaveBeenCalled()
        })

        it('keeps an entry signed in when the provider refuses a document its account cannot open (RER-1679)', async () => {
            const refusal =
                "Permission denied for document with id '1f2g'. The connected account does not have access to this document. Please verify the document exists and has been shared with the connected account. API response: The caller does not have permission"
            vi.mocked(getVaultItem).mockResolvedValue(entry() as never)
            vi.mocked(executeTool).mockResolvedValue({ successful: false, error: refusal, data: { message: refusal, status_code: 403 } })

            const body = await (await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-vault-item': 'item-1' }), context())).json()

            expect(JSON.parse(body.result.content[0].text).error).toBe(refusal)
            expect(patchVaultItem).not.toHaveBeenCalled()
            expect(alertLostVaultEntry).not.toHaveBeenCalled()
        })

        it('tells the admins only once, and never when the box kept the entry signed in', async () => {
            vi.mocked(executeTool).mockResolvedValue({ successful: false, data: null, error: 'No connected account found' })
            vi.mocked(getVaultItem).mockResolvedValue(entry({ status: 'needs_auth' }) as never)
            await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-vault-item': 'item-1' }), context())
            expect(alertLostVaultEntry).not.toHaveBeenCalled()

            vi.mocked(getVaultItem).mockResolvedValue(entry() as never)
            vi.mocked(patchVaultItem).mockRejectedValueOnce(new Error('box unreachable'))
            await POST(request(toolCall('GMAIL_SEND_EMAIL'), { 'x-rerun-vault-item': 'item-1' }), context())
            expect(alertLostVaultEntry).not.toHaveBeenCalled()
        })
    })

    describe('a file of the box', () => {
        const conn: EngineConnection = { baseUrl: 'https://box.test', apiKey: 'k' }
        const FILE_UPLOADABLE = { type: 'object', required: ['name', 'mimetype', 's3key'], properties: { name: { type: 'string' }, s3key: { type: 'string' }, mimetype: { type: 'string' } }, file_uploadable: true }
        const SEND_SCHEMA = { type: 'object', properties: { recipient_email: { type: 'string' }, attachment: { anyOf: [FILE_UPLOADABLE, { type: 'array', items: FILE_UPLOADABLE }] } } }

        function send(attachment: unknown) {
            return request({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'GMAIL_SEND_EMAIL', arguments: { recipient_email: 'press@hotel.test', attachment } } })
        }

        async function errorText(response: Response): Promise<string> {
            const body = await response.json()
            expect(body.result.isError).toBe(true)
            return JSON.parse(body.result.content[0].text).error
        }

        function boxFile(bytes: number, type = 'application/pdf') {
            return new Response(new Uint8Array(bytes), { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(bytes) } })
        }

        beforeEach(() => {
            vi.mocked(getWorkspaceConnection).mockResolvedValue(conn)
            vi.mocked(listToolkitTools).mockResolvedValue([{ slug: 'GMAIL_SEND_EMAIL', name: 'Send', description: 'Send an email', inputParameters: SEND_SCHEMA }])
            vi.mocked(fetchRawFile).mockResolvedValue(boxFile(1024))
            vi.mocked(uploadComposioFile).mockResolvedValue('project/files/kit.pdf')
        })

        it('lists a file input as the path of a file, never as a Composio key', async () => {
            const body = await (await POST(request({ jsonrpc: '2.0', id: 2, method: 'tools/list' }), context())).json()

            const attachment = body.result.tools[0].inputSchema.properties.attachment
            expect(attachment.anyOf[0]).toMatchObject({ type: 'string' })
            expect(JSON.stringify(attachment)).not.toContain('s3key')
        })

        it('uploads the file of the coworker privately and sends its key to Composio', async () => {
            const response = await POST(send('verified-kit/kit.pdf'), context())

            expect(await response.json()).toMatchObject({ result: { structuredContent: { id: 'msg-1' } } })
            expect(fetchRawFile).toHaveBeenCalledWith(conn, '/agents/engine-own/files', 'verified-kit/kit.pdf')
            expect(uploadComposioFile).toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', 'gmail', { name: 'kit.pdf', mimetype: 'application/pdf', bytes: expect.any(Uint8Array) })
            expect(executeTool).toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', actingAs(composioUserId('agent-own')), {
                recipient_email: 'press@hotel.test',
                attachment: { name: 'kit.pdf', mimetype: 'application/pdf', s3key: 'project/files/kit.pdf' },
            })
        })

        it('names the type of a file the box serves as plain bytes', async () => {
            vi.mocked(fetchRawFile).mockResolvedValue(boxFile(1024, 'application/octet-stream'))

            await POST(send('decks/offer.pptx'), context())

            const mimetype = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
            expect(uploadComposioFile).toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', 'gmail', expect.objectContaining({ name: 'offer.pptx', mimetype }))
            expect(executeTool).toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', actingAs(composioUserId('agent-own')), expect.objectContaining({ attachment: expect.objectContaining({ mimetype }) }))
        })

        it('reads an absolute path of the shared space in the shared files', async () => {
            await POST(send(['/home/rerun/rerun/shared/content/media-kit.pdf']), context())

            expect(fetchRawFile).toHaveBeenCalledWith(conn, '/shared/files', 'content/media-kit.pdf')
            expect(executeTool).toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', actingAs(composioUserId('agent-own')), expect.objectContaining({ attachment: [{ name: 'media-kit.pdf', mimetype: 'application/pdf', s3key: 'project/files/kit.pdf' }] }))
        })

        it('finds a relative path in the shared space when the coworker workspace has no such file', async () => {
            vi.mocked(fetchRawFile).mockImplementation(async (_conn, base) => (base === '/shared/files' ? boxFile(1024) : Response.json({ error: 'file not found' }, { status: 404 })))

            await POST(send('content/media-kit.pdf'), context())

            expect(vi.mocked(fetchRawFile).mock.calls.map(([, base, path]) => [base, path])).toEqual([
                ['/agents/engine-own/files', 'content/media-kit.pdf'],
                ['/shared/files', 'content/media-kit.pdf'],
            ])
            expect(executeTool).toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', actingAs(composioUserId('agent-own')), expect.objectContaining({ attachment: { name: 'media-kit.pdf', mimetype: 'application/pdf', s3key: 'project/files/kit.pdf' } }))
        })

        it('says which file is missing once both places are looked at, and sends nothing', async () => {
            vi.mocked(fetchRawFile).mockImplementation(async () => Response.json({ error: 'file not found' }, { status: 404 }))

            const text = await errorText(await POST(send('verified-kit/gone.pdf'), context()))

            expect(text).toBe('No file at verified-kit/gone.pdf in your files or the shared space.')
            expect(vi.mocked(fetchRawFile).mock.calls.map(([, base]) => base)).toEqual(['/agents/engine-own/files', '/shared/files'])
            expect(uploadComposioFile).not.toHaveBeenCalled()
            expect(executeTool).not.toHaveBeenCalled()
        })

        it('refuses a file over the limit before reading it, and sends nothing', async () => {
            vi.mocked(fetchRawFile).mockResolvedValue(new Response(null, { status: 200, headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(26 * 1024 * 1024) } }))

            const text = await errorText(await POST(send('films/trip.mp4'), context()))

            expect(text).toBe('trip.mp4 is over 25 MB, too large to attach.')
            expect(uploadComposioFile).not.toHaveBeenCalled()
            expect(executeTool).not.toHaveBeenCalled()
        })

        it('refuses a sender the account cannot send as before reading any attachment', async () => {
            vi.mocked(executeTool).mockResolvedValue({ successful: true, data: { sendAs: [{ sendAsEmail: 'hello@hotel.test', isPrimary: true }] }, error: null })

            const text = await errorText(await POST(request({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'GMAIL_SEND_EMAIL', arguments: { recipient_email: 'press@hotel.test', from_email: 'press@elsewhere.test', attachment: 'verified-kit/kit.pdf' } } }), context()))

            expect(text).toContain('"press@elsewhere.test" is not a verified')
            expect(fetchRawFile).not.toHaveBeenCalled()
            expect(uploadComposioFile).not.toHaveBeenCalled()
            expect(executeTool).not.toHaveBeenCalledWith('rerun', 'GMAIL_SEND_EMAIL', expect.anything(), expect.anything())
        })

        it('refuses the workspace of another coworker without reading it', async () => {
            const text = await errorText(await POST(send('/home/rerun/rerun/agents/engine-foreign/workspace/kit.pdf'), context()))

            expect(text).toMatch(/^Give the path of a file in your workspace or in the shared space/)
            expect(fetchRawFile).not.toHaveBeenCalled()
            expect(executeTool).not.toHaveBeenCalled()
        })
    })
})
