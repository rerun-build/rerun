import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { attachVaultItem, deleteVaultItem, deleteVaultToken, getVaultItem, getVaultItemMcpStatuses, patchVaultItem, putVaultItemHealth, updateVaultItemEnv } from '@/lib/engine/vault-client'
import { fetchPublic } from '@/lib/net/public-fetch'
import { editVaultMcp } from './vault-install.service'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/supabase-helpers', () => ({ selectAll: vi.fn(), selectMany: vi.fn() }))
vi.mock('@rerun/cloud/apps.server', () => ({ paidAppFlags: vi.fn() }))
vi.mock('@/lib/engine/vault-client', () => ({ attachVaultItem: vi.fn(), createVaultItem: vi.fn(), getVaultItem: vi.fn(), listVaultItems: vi.fn(), updateVaultItemEnv: vi.fn(), patchVaultItem: vi.fn(), deleteVaultItem: vi.fn(), deleteVaultToken: vi.fn(), putVaultItemHealth: vi.fn(), getVaultItemMcpStatuses: vi.fn(async () => null) }))
vi.mock('./services.service', () => ({ loadManifest: vi.fn(), toAuthMethodSummaries: vi.fn() }))
vi.mock('@/lib/net/public-fetch', () => ({ fetchPublic: vi.fn() }))
vi.mock('./vault.service', async () => ({
    rethrowConflict: (await vi.importActual<typeof import('./vault.service')>('./vault.service')).rethrowConflict,
    readItem: async (ctx: { conn: never }, id: string) => (await import('@/lib/engine/vault-client')).getVaultItem(ctx.conn, id),
    vaultContext: vi.fn(async () => ({ actor: { kind: 'user', userId: 'user-1', workspaceId: 7 }, conn: {}, coworkers: [], byEngineId: new Map() })),
    assertCanChangeItem: vi.fn(async () => {}),
}))

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getVaultItemMcpStatuses).mockReset().mockResolvedValue(null)
})

// RER-203: a server added with a wrong address is put right in its entry, without adding it again.
describe('editVaultMcp', () => {
    const LOURO = {
        id: 'louro',
        kind: 'mcp',
        name: 'louro',
        status: 'needs_auth',
        mcpServers: [{ name: 'louro', url: 'https://wrong.louro.test/mcp', args: [], env: {}, headers: {} }],
        oauth: { serverName: 'louro', url: 'https://wrong.louro.test/mcp' },
        agentIds: ['e-alice'],
        sharedWithAll: false,
        envKeys: [],
        tokens: ['louro'],
    }
    const WITH_KEY = {
        ...LOURO,
        id: 'docs',
        name: 'Company docs',
        status: 'active',
        mcpServers: [{ name: 'company-docs', url: 'https://docs.acme.test/mcp', args: [], env: {}, headers: { Authorization: '${VAULT_COMPANY_DOCS_AUTHORIZATION}' } }],
        oauth: undefined,
        envKeys: ['VAULT_COMPANY_DOCS_AUTHORIZATION'],
        tokens: [],
    }

    beforeEach(() => {
        vi.mocked(patchVaultItem).mockImplementation((async (_c: unknown, id: string, patch: Record<string, unknown>) => ({ ...[LOURO, WITH_KEY].find(item => item.id === id), ...patch })) as never)
    })
    afterEach(() => {
        vi.mocked(patchVaultItem).mockReset()
        vi.mocked(getVaultItem).mockReset()
    })

    const edited = () => vi.mocked(patchVaultItem).mock.calls[0][2]

    it('renames an entry alone, keeping its server, its sign-in and its coworkers', async () => {
        vi.mocked(getVaultItem).mockResolvedValueOnce(LOURO as never)
        await editVaultMcp('louro', { name: 'Louro prod', url: 'https://wrong.louro.test/mcp' })
        expect(patchVaultItem).toHaveBeenCalledTimes(1)
        expect(edited()).toEqual({ name: 'Louro prod' })
        expect(deleteVaultToken).not.toHaveBeenCalled()
        expect(attachVaultItem).not.toHaveBeenCalled()
    })

    it('forgets the old token at a new address and asks for the sign-in again, under the same server name', async () => {
        vi.mocked(getVaultItem).mockResolvedValueOnce(LOURO as never)
        vi.mocked(fetchPublic).mockResolvedValueOnce(new Response(null, { status: 401 }))
        await editVaultMcp('louro', { name: 'louro', url: 'https://mcp.louro.test/mcp' })
        expect(deleteVaultToken).toHaveBeenCalledWith({}, 'louro', 'louro')
        expect(edited()).toMatchObject({ status: 'needs_auth', oauth: { serverName: 'louro', url: 'https://mcp.louro.test/mcp' }, mcpServers: [{ name: 'louro', url: 'https://mcp.louro.test/mcp', headers: {} }] })
        expect(getVaultItemMcpStatuses).not.toHaveBeenCalled()
        expect(attachVaultItem).not.toHaveBeenCalled()
    })

    it('keeps Ask before posting at a new address', async () => {
        vi.mocked(getVaultItem).mockResolvedValueOnce({ ...LOURO, mcpServers: [{ ...LOURO.mcpServers[0], askBeforeWriting: true }] } as never)
        vi.mocked(fetchPublic).mockResolvedValueOnce(new Response(null, { status: 401 }))
        await editVaultMcp('louro', { name: 'louro', url: 'https://mcp.louro.test/mcp' })
        expect(edited()).toMatchObject({ mcpServers: [{ name: 'louro', url: 'https://mcp.louro.test/mcp', askBeforeWriting: true }] })
    })

    it('tests a new address that answers without a sign-in, and calls it connected', async () => {
        vi.mocked(getVaultItem).mockResolvedValueOnce(LOURO as never)
        vi.mocked(fetchPublic).mockResolvedValueOnce(new Response('{}', { status: 200 }))
        vi.mocked(getVaultItemMcpStatuses).mockResolvedValueOnce([{ name: 'louro', status: 'connected', transport: 'http', toolCount: 4 }])
        await expect(editVaultMcp('louro', { name: 'louro', url: 'https://mcp.louro.test/mcp' })).resolves.toMatchObject({ test: { outcome: 'passed', toolCount: 4 } })
        expect(edited()).toMatchObject({ status: 'active' })
    })

    it('keeps a header left empty, and puts a new value in a variable of its own until it holds', async () => {
        vi.mocked(getVaultItem).mockResolvedValue(WITH_KEY as never)
        await editVaultMcp('docs', { name: 'Company docs', url: 'https://docs.acme.test/v2/mcp', headers: [{ name: 'Authorization', value: '' }] })
        expect(edited()).toMatchObject({ oauth: null, mcpServers: [{ headers: { Authorization: '${VAULT_COMPANY_DOCS_AUTHORIZATION}' } }] })
        expect(updateVaultItemEnv).not.toHaveBeenCalled()

        vi.mocked(patchVaultItem).mockClear()
        await editVaultMcp('docs', { name: 'Company docs', url: 'https://docs.acme.test/mcp', headers: [{ name: 'Authorization', value: 'Bearer new' }] })
        expect(updateVaultItemEnv).toHaveBeenNthCalledWith(1, {}, 'docs', { set: { VAULT_COMPANY_DOCS_AUTHORIZATION_2: 'Bearer new' } })
        expect(edited()).toMatchObject({ mcpServers: [{ headers: { Authorization: '${VAULT_COMPANY_DOCS_AUTHORIZATION_2}' } }] })
        expect(updateVaultItemEnv).toHaveBeenNthCalledWith(2, {}, 'docs', { remove: ['VAULT_COMPANY_DOCS_AUTHORIZATION'] })
    })

    it('gives the entry back as it was when the new address does not answer', async () => {
        const health = { signedInAt: '2026-12-01T10:00:00.000Z', testedAt: '2026-12-02T10:00:00.000Z', passedAt: null, toolCount: 1, tools: [{ name: 'search_docs', reads: true }], problem: 'rejected', host: 'docs.acme.test', lostAt: null }
        vi.mocked(getVaultItem).mockResolvedValueOnce({ ...WITH_KEY, health } as never)
        vi.mocked(getVaultItemMcpStatuses).mockResolvedValueOnce([{ name: 'company-docs', status: 'error', transport: 'http', toolCount: 0, error: 'fetch failed (ENOTFOUND)' }])
        await expect(editVaultMcp('docs', { name: 'Docs', url: 'https://nowhere.acme.test/mcp', headers: [{ name: 'Authorization', value: 'Bearer new' }] })).rejects.toMatchObject({ code: 'serviceUnreachable', params: { host: 'nowhere.acme.test' } })
        expect(vi.mocked(patchVaultItem).mock.calls[1][2]).toEqual({ name: 'Company docs', mcpServers: WITH_KEY.mcpServers, oauth: null, status: 'active' })
        expect(updateVaultItemEnv).toHaveBeenLastCalledWith({}, 'docs', { remove: ['VAULT_COMPANY_DOCS_AUTHORIZATION_2'] })
        expect(putVaultItemHealth).toHaveBeenCalledWith({}, 'docs', { testedAt: health.testedAt, passedAt: null, toolCount: 1, tools: health.tools, problem: 'rejected', error: null, host: 'docs.acme.test', lostAt: null })
        expect(deleteVaultItem).not.toHaveBeenCalled()
    })

    it('takes back the variables it wrote when the box refuses the change', async () => {
        vi.mocked(getVaultItem).mockResolvedValueOnce(WITH_KEY as never)
        vi.mocked(patchVaultItem).mockRejectedValueOnce(new Error('engine 500'))
        await expect(editVaultMcp('docs', { name: 'Docs', url: 'https://docs2.acme.test/mcp', headers: [{ name: 'Authorization', value: 'Bearer new' }] })).rejects.toThrow('engine 500')
        await vi.waitFor(() => expect(updateVaultItemEnv).toHaveBeenLastCalledWith({}, 'docs', { remove: ['VAULT_COMPANY_DOCS_AUTHORIZATION_2'] }))
        expect(vi.mocked(patchVaultItem).mock.calls[1][2]).toEqual({ name: 'Company docs', mcpServers: WITH_KEY.mcpServers, oauth: null, status: 'active' })
    })

    // RER-820: a command started on a linked computer stays there through an edit that does not move it.
    it('keeps the computer a command runs on, and moves it back to the workspace machine when asked', async () => {
        const resolve = { ...WITH_KEY, id: 'resolve', name: 'Resolve', mcpServers: [{ name: 'resolve', command: 'node', args: ['resolve-mcp.mjs'], env: {}, headers: {}, runsOn: 'studio-mac-id' }], envKeys: [] }
        vi.mocked(getVaultItem).mockResolvedValue(resolve as never)
        await editVaultMcp('resolve', { name: 'Resolve', command: 'node', args: ['resolve-mcp.mjs', '--verbose'] })
        expect(edited()).toMatchObject({ mcpServers: [{ command: 'node', args: ['resolve-mcp.mjs', '--verbose'], runsOn: 'studio-mac-id' }] })

        vi.mocked(patchVaultItem).mockClear()
        await editVaultMcp('resolve', { name: 'Resolve', command: 'node', args: ['resolve-mcp.mjs'], runsOn: null })
        expect(edited().mcpServers).toEqual([{ name: 'resolve', command: 'node', args: ['resolve-mcp.mjs'], headers: {}, env: {} }])
    })

    it('refuses a name too long before writing anything', async () => {
        vi.mocked(getVaultItem).mockResolvedValueOnce(WITH_KEY as never)
        await expect(editVaultMcp('docs', { name: 'x'.repeat(121), url: 'https://docs2.acme.test/mcp', headers: [{ name: 'Authorization', value: 'Bearer new' }] })).rejects.toThrow()
        expect(patchVaultItem).not.toHaveBeenCalled()
        expect(updateVaultItemEnv).not.toHaveBeenCalled()
    })

    it('keeps a variable a kept line still reads, whatever the way it is written', async () => {
        const shared = { ...WITH_KEY, mcpServers: [{ ...WITH_KEY.mcpServers[0], headers: { Authorization: 'Bearer ${VAULT_TOKEN}', 'X-Token': '${VAULT_TOKEN}' } }], envKeys: ['VAULT_TOKEN'] }
        vi.mocked(getVaultItem).mockResolvedValueOnce(shared as never)
        await editVaultMcp('docs', { name: 'Company docs', url: 'https://docs.acme.test/v2/mcp', headers: [{ name: 'Authorization', value: '' }] })
        expect(edited()).toMatchObject({ mcpServers: [{ headers: { Authorization: 'Bearer ${VAULT_TOKEN}' } }] })
        expect(updateVaultItemEnv).not.toHaveBeenCalled()
    })

    // RER-1015: the key of an address is a variable only that address reads.
    it('keeps the key its address reads, and offers that server no sign-in', async () => {
        const url = 'https://docs.acme.test/mcp?api_key=${VAULT_COMPANY_DOCS_API_KEY}'
        const inAddress = { ...WITH_KEY, mcpServers: [{ ...WITH_KEY.mcpServers[0], url, headers: {} }], envKeys: ['VAULT_COMPANY_DOCS_API_KEY'] }
        vi.mocked(getVaultItem).mockResolvedValueOnce(inAddress as never)
        await editVaultMcp('docs', { name: 'Company docs', url, headers: [{ name: 'X-Team', value: '7' }] })
        expect(edited()).toMatchObject({ mcpServers: [{ url }], oauth: null })
        expect(fetchPublic).not.toHaveBeenCalled()
        expect(updateVaultItemEnv).not.toHaveBeenCalledWith({}, 'docs', { remove: expect.anything() })
    })

    it('keeps waiting on its sign-in a new address that turns a call without a key away', async () => {
        vi.mocked(getVaultItem).mockResolvedValueOnce({ ...LOURO, status: 'active', tokens: [] } as never)
        vi.mocked(fetchPublic).mockResolvedValueOnce(new Response(null, { status: 405 }))
        vi.mocked(getVaultItemMcpStatuses).mockResolvedValueOnce([{ name: 'louro', status: 'needs_auth', transport: 'http', toolCount: 0, error: 'Unauthorized (HTTP 401)' }])
        await expect(editVaultMcp('louro', { name: 'louro', url: 'https://mcp.louro.test/mcp' })).resolves.toMatchObject({ item: { status: 'needs_auth' }, test: null })
        expect(vi.mocked(patchVaultItem).mock.calls[1][2]).toEqual({ status: 'needs_auth' })
    })

    it('gives back signed out a server whose token the refused change already forgot', async () => {
        vi.mocked(getVaultItem).mockResolvedValueOnce({ ...LOURO, status: 'active' } as never)
        vi.mocked(fetchPublic).mockResolvedValueOnce(new Response('{}', { status: 200 }))
        vi.mocked(getVaultItemMcpStatuses).mockResolvedValueOnce([{ name: 'louro', status: 'error', transport: 'http', toolCount: 0, error: 'fetch failed (ENOTFOUND)' }])
        await expect(editVaultMcp('louro', { name: 'louro', url: 'https://nowhere.louro.test/mcp' })).rejects.toMatchObject({ code: 'serviceUnreachable' })
        expect(deleteVaultToken).toHaveBeenCalledWith({}, 'louro', 'louro')
        expect(vi.mocked(patchVaultItem).mock.calls[1][2]).toMatchObject({ mcpServers: LOURO.mcpServers, oauth: LOURO.oauth, status: 'needs_auth' })
    })

    // RER-1282: the secret of the person's own OAuth app goes with the sign-in it was for.
    it("forgets the secret of the person's own OAuth app once a header replaces the sign-in", async () => {
        const secretVar = 'VAULT_LOURO_OAUTH_CLIENT_SECRET'
        vi.mocked(getVaultItem).mockResolvedValueOnce({ ...LOURO, oauth: { ...LOURO.oauth, client: { clientId: 'cid', tokenAuthMethod: 'client_secret_post', secretVar } }, envKeys: [secretVar] } as never)
        await editVaultMcp('louro', { name: 'louro', url: 'https://wrong.louro.test/mcp', headers: [{ name: 'Authorization', value: 'Bearer k' }] })
        expect(edited()).toMatchObject({ oauth: null })
        expect(updateVaultItemEnv).toHaveBeenLastCalledWith({}, 'louro', { remove: [secretVar] })
    })

    describe('a variable named by the address, on the same host', () => {
        const KEY = 'VAULT_COMPANY_DOCS_AUTHORIZATION'

        it.each([
            ['its value', `https://docs.acme.test/mcp?key=\${${KEY}}`],
            ['the path of its file', `https://docs.acme.test/mcp#\${file:${KEY}}`],
        ])('asks for a stored value again: %s', async (_case, url) => {
            vi.mocked(getVaultItem).mockResolvedValue(WITH_KEY as never)
            await expect(editVaultMcp('docs', { name: 'Company docs', url, headers: [{ name: 'Authorization', value: '' }] })).rejects.toMatchObject({ code: 'vaultHeaderValueMissing' })
            expect(patchVaultItem).not.toHaveBeenCalled()
            expect(updateVaultItemEnv).not.toHaveBeenCalled()
        })

        it('keeps the one the address already read, written the same way', async () => {
            const at = (path: string, ref: string) => `https://docs.acme.test${path}?api_key=${ref}`
            const inAddress = { ...WITH_KEY, mcpServers: [{ ...WITH_KEY.mcpServers[0], url: at('/mcp', `\${${KEY}}`), headers: {} }] }
            vi.mocked(getVaultItem).mockResolvedValue(inAddress as never)
            await editVaultMcp('docs', { name: 'Company docs', url: at('/v2/mcp', `\${${KEY}}`) })
            expect(edited()).toMatchObject({ mcpServers: [{ url: at('/v2/mcp', `\${${KEY}}`) }] })
            expect(updateVaultItemEnv).not.toHaveBeenCalled()

            await expect(editVaultMcp('docs', { name: 'Company docs', url: at('/v2/mcp', `\${file:${KEY}}`) })).rejects.toMatchObject({ code: 'vaultHeaderValueMissing' })
        })

        it('never writes a new value under a name the address already reads', async () => {
            vi.mocked(getVaultItem).mockResolvedValue(WITH_KEY as never)
            await editVaultMcp('docs', { name: 'Company docs', url: `https://docs.acme.test/mcp?key=\${${KEY}_2}`, headers: [{ name: 'Authorization', value: 'Bearer new' }] })
            expect(updateVaultItemEnv).toHaveBeenNthCalledWith(1, {}, 'docs', { set: { [`${KEY}_3`]: 'Bearer new' } })
        })
    })

    describe('at another host', () => {
        const KEY = 'VAULT_COMPANY_DOCS_AUTHORIZATION'
        const HEADER = { name: 'Authorization', value: '' }

        it.each([
            ['another host', { url: 'https://docs2.acme.test/mcp', headers: [HEADER] }],
            ['another port', { url: 'https://docs.acme.test:8443/mcp', headers: [HEADER] }],
            ['another scheme', { url: 'http://docs.acme.test/mcp', headers: [HEADER] }],
            ['a host read from a variable', { url: 'https://${HOST}/mcp', headers: [HEADER] }],
            ['a variable in front of the host', { url: 'https://${VAULT_COMPANY_DOCS_X_TEAM}@docs.acme.test/mcp', headers: [HEADER, { name: 'X-Team', value: '7' }] }],
            ['a variable as the password of the address', { url: 'https://docs:${VAULT_COMPANY_DOCS_X_TEAM}@docs.acme.test/mcp', headers: [HEADER, { name: 'X-Team', value: '7' }] }],
            ['a stored variable in the address', { url: `https://docs2.acme.test/mcp?key=\${${KEY}}`, headers: [] }],
            ['a stored variable in a command', { command: 'npx', args: ['docs-mcp', `--key=\${${KEY}}`] }],
        ])('asks for the values again: %s', async (_case, target) => {
            vi.mocked(getVaultItem).mockResolvedValue(WITH_KEY as never)
            await expect(editVaultMcp('docs', { name: 'Company docs', ...target })).rejects.toMatchObject({ code: 'vaultHeaderValueMissing' })
            expect(patchVaultItem).not.toHaveBeenCalled()
            expect(updateVaultItemEnv).not.toHaveBeenCalled()
            expect(deleteVaultToken).not.toHaveBeenCalled()
            expect(fetchPublic).not.toHaveBeenCalled()
        })

        it('never takes two addresses that are not http for the same host', async () => {
            vi.mocked(getVaultItem).mockResolvedValue({ ...WITH_KEY, mcpServers: [{ ...WITH_KEY.mcpServers[0], url: 'docs://docs.acme.test/mcp' }] } as never)
            await expect(editVaultMcp('docs', { name: 'Company docs', url: 'docs://docs2.acme.test/mcp', headers: [HEADER] })).rejects.toMatchObject({ code: 'vaultHeaderValueMissing' })
            expect(patchVaultItem).not.toHaveBeenCalled()
        })

        it('takes a value typed again, and removes all it had', async () => {
            vi.mocked(getVaultItem).mockResolvedValue({ ...WITH_KEY, envKeys: [KEY, 'VAULT_COMPANY_DOCS_OLD'] } as never)
            await editVaultMcp('docs', { name: 'Company docs', url: 'https://docs2.acme.test/mcp', headers: [{ name: 'Authorization', value: 'Bearer new' }] })
            expect(edited()).toMatchObject({ mcpServers: [{ url: 'https://docs2.acme.test/mcp', headers: { Authorization: `\${${KEY}_2}` } }] })
            expect(updateVaultItemEnv).toHaveBeenLastCalledWith({}, 'docs', { remove: [KEY, 'VAULT_COMPANY_DOCS_OLD'] })
        })

        it('leaves no stored variable to a command that takes the place of an address', async () => {
            vi.mocked(getVaultItem).mockResolvedValue({ ...WITH_KEY, envKeys: [KEY, 'VAULT_COMPANY_DOCS_OLD'] } as never)
            await editVaultMcp('docs', { name: 'Company docs', command: 'npx', args: ['docs-mcp'], env: [{ name: 'DOCS_KEY', value: 'k' }] })
            expect(edited()).toMatchObject({ mcpServers: [{ command: 'npx', env: { DOCS_KEY: '${VAULT_COMPANY_DOCS_DOCS_KEY}' } }] })
            expect(updateVaultItemEnv).toHaveBeenCalledTimes(1)
            expect(updateVaultItemEnv).toHaveBeenCalledWith({}, 'docs', { set: { VAULT_COMPANY_DOCS_DOCS_KEY: 'k' }, remove: [KEY, 'VAULT_COMPANY_DOCS_OLD'] })
            expect(vi.mocked(updateVaultItemEnv).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(patchVaultItem).mock.invocationCallOrder[0])
        })

        it("leaves the person's own OAuth app with the host it was made for", async () => {
            const secretVar = 'VAULT_LOURO_OAUTH_CLIENT_SECRET'
            const client = { clientId: 'cid', tokenAuthMethod: 'client_secret_post', secretVar }
            const own = { ...LOURO, oauth: { ...LOURO.oauth, client }, envKeys: [secretVar] }
            vi.mocked(getVaultItem).mockResolvedValueOnce(own as never)
            await editVaultMcp('louro', { name: 'louro', url: 'https://wrong.louro.test/v2/mcp' })
            expect(edited()).toMatchObject({ oauth: { url: 'https://wrong.louro.test/v2/mcp', client } })
            expect(updateVaultItemEnv).not.toHaveBeenCalled()

            vi.mocked(patchVaultItem).mockClear()
            vi.mocked(getVaultItem).mockResolvedValueOnce(own as never)
            await editVaultMcp('louro', { name: 'louro', url: 'https://mcp.louro.test/mcp' })
            expect(edited().oauth).toEqual({ serverName: 'louro', url: 'https://mcp.louro.test/mcp' })
            expect(updateVaultItemEnv).toHaveBeenLastCalledWith({}, 'louro', { remove: [secretVar] })
        })
    })

    it('edits only the server of a custom MCP entry', async () => {
        vi.mocked(getVaultItem).mockResolvedValueOnce({ ...LOURO, kind: 'service' } as never)
        await expect(editVaultMcp('louro', { name: 'louro', url: 'https://mcp.louro.test/mcp' })).rejects.toThrow()
        vi.mocked(getVaultItem).mockResolvedValueOnce(LOURO as never)
        await expect(editVaultMcp('louro', { name: 'louro' })).rejects.toMatchObject({ code: 'vaultMcpTarget' })
        expect(patchVaultItem).not.toHaveBeenCalled()
    })
})
