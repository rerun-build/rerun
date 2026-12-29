import { beforeEach, describe, expect, it, vi } from 'vitest'

import { EngineRequestError, supportsVaultKeepScheme } from '@/lib/engine/client'
import { createVaultItem, getVaultItem, updateVaultItemEnv } from '@/lib/engine/vault-client'
import { addVaultMcp, replaceSecretValues, saveSecretsToVault } from './vault-install.service'
import { assertManagesCoworker, shareVaultEntry } from './vault.service'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@rerun/cloud/apps.server', () => ({ paidAppFlags: vi.fn() }))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), supportsVaultKeepScheme: vi.fn(async () => false) }))
vi.mock('@/lib/engine/vault-client', () => ({ createVaultItem: vi.fn(async (_c: unknown, input: Record<string, unknown>) => ({ id: 'new', ...input })), attachVaultItem: vi.fn(), getVaultItem: vi.fn(), updateVaultItemEnv: vi.fn(), getVaultItemMcpStatuses: vi.fn(async () => null) }))
vi.mock('./vault.service', async () => {
    const actual = await vi.importActual<typeof import('./vault.service')>('./vault.service')
    const alice = { id: 'alice', engineAgentId: 'e-alice', name: 'Alice', spaceId: 'box' }
    return {
        rethrowConflict: actual.rethrowConflict,
        readItem: async (ctx: { conn: never }, id: string) => (await import('@/lib/engine/vault-client')).getVaultItem(ctx.conn, id),
        requireManageShared: actual.requireManageShared,
        vaultContext: vi.fn(async (actor?: unknown) => ({ actor: actor ?? { kind: 'user', userId: 'user-1', workspaceId: 7 }, conn: {}, coworkers: [alice], byEngineId: new Map([[alice.engineAgentId, alice]]) })),
        assertCanAdd: vi.fn(async () => {}),
        assertCanChangeItem: vi.fn(async () => {}),
        assertManagesCoworker: vi.fn(async (ctx: { coworkers: { id: string }[] }, id: string) => ctx.coworkers.find(c => c.id === id)),
        shareVaultEntry: vi.fn(async (id: string) => ({ id, sharedWithAll: true })),
        recordVaultAdded: vi.fn(),
    }
})

beforeEach(() => vi.clearAllMocks())

describe('saveSecretsToVault', () => {
    const ACTOR = { kind: 'user', userId: 'user-1', workspaceId: 7, role: 'admin', boxScope: 'all' } as const

    it('keeps every key of the form in one new secret, lent to the coworkers named', async () => {
        await saveSecretsToVault({ name: 'OpenAI key', agentIds: ['alice'] }, { OPENAI_API_KEY: 'sk-1' }, ACTOR)
        expect(createVaultItem).toHaveBeenCalledWith({}, expect.objectContaining({ kind: 'secret', name: 'OpenAI key', env: { OPENAI_API_KEY: 'sk-1' }, agentIds: ['e-alice'] }))
        expect(shareVaultEntry).not.toHaveBeenCalled()
    })

    it('lends it to a coworker the Chief of Staff names by the id the engine knows it by', async () => {
        vi.mocked(assertManagesCoworker).mockResolvedValueOnce({ id: 'alice', engineAgentId: 'e-alice', name: 'Alice', spaceId: 'box' })
        await saveSecretsToVault({ name: 'Base44 Tech PAT', agentIds: ['e-alice'] }, { BASE44_TECH_TOKEN: 't' }, ACTOR)
        expect(assertManagesCoworker).toHaveBeenCalledWith(expect.objectContaining({ actor: ACTOR }), 'e-alice')
        expect(createVaultItem).toHaveBeenCalledWith({}, expect.objectContaining({ kind: 'secret', name: 'Base44 Tech PAT', agentIds: ['e-alice'] }))
    })

    it('gives it to every coworker when asked', async () => {
        await saveSecretsToVault({ name: 'OpenAI key', sharedWithAll: true }, { OPENAI_API_KEY: 'sk-1' }, ACTOR)
        expect(createVaultItem).toHaveBeenCalledWith({}, expect.objectContaining({ kind: 'secret', sharedWithAll: true }))
        expect(shareVaultEntry).not.toHaveBeenCalled()
    })

    it('refuses a share with every coworker to a member before writing anything', async () => {
        const member = { ...ACTOR, role: 'member' } as const
        await expect(saveSecretsToVault({ name: 'OpenAI key', sharedWithAll: true }, { OPENAI_API_KEY: 'sk-1' }, member)).rejects.toThrow('Only an admin')
        expect(createVaultItem).not.toHaveBeenCalled()
        expect(shareVaultEntry).not.toHaveBeenCalled()
    })

    it('refuses it to a member for an MCP server too, whoever calls', async () => {
        const member = { ...ACTOR, role: 'member' } as const
        await expect(addVaultMcp({ name: 'Docs', url: 'https://docs.acme.test/mcp', sharedWithAll: true }, member)).rejects.toThrow('Only an admin')
        expect(createVaultItem).not.toHaveBeenCalled()
    })

    it('writes nothing more when the names clash with an entry every coworker gets', async () => {
        vi.mocked(createVaultItem).mockRejectedValueOnce(new EngineRequestError(`rerun-engine POST /vault failed: 409 ${JSON.stringify({ error: 'x', conflicts: [{ agentId: '*', itemId: 'item-1', kind: 'env', name: 'OPENAI_API_KEY' }] })}`, 409))
        await expect(saveSecretsToVault({ name: 'OpenAI key', sharedWithAll: true }, { OPENAI_API_KEY: 'sk-1' }, ACTOR)).rejects.toThrow('Every coworker already gets')
        expect(createVaultItem).toHaveBeenCalledTimes(1)
        expect(shareVaultEntry).not.toHaveBeenCalled()
    })

    it('refuses a server whose header has no value, or a value no header reads, before writing anything', async () => {
        const target = { name: 'Docs', mcpServer: { url: 'https://docs.acme.test/mcp', headers: [{ header: 'Authorization', key: 'DOCS_TOKEN' }] } }
        await expect(saveSecretsToVault(target, { OTHER_KEY: 'x' }, ACTOR)).rejects.toThrow('every key')
        await expect(saveSecretsToVault(target, { DOCS_TOKEN: 't', OTHER_KEY: 'x' }, ACTOR)).rejects.toThrow('every key')
        expect(createVaultItem).not.toHaveBeenCalled()
    })

    it('puts the prefix of a header before the value typed', async () => {
        await saveSecretsToVault({ name: 'Docs', mcpServer: { url: 'https://docs.acme.test/mcp', headers: [{ header: 'Authorization', key: 'DOCS_TOKEN', prefix: 'Bearer' }] } }, { DOCS_TOKEN: 't' }, ACTOR)
        const input = vi.mocked(createVaultItem).mock.calls[0][1] as { env: Record<string, string> }
        expect(Object.values(input.env)).toEqual(['Bearer t'])
    })

    it('makes a custom MCP server whose headers the form fills', async () => {
        await saveSecretsToVault({ name: 'Docs', mcpServer: { url: 'https://docs.acme.test/mcp', headers: [{ header: 'Authorization', key: 'DOCS_TOKEN' }] } }, { DOCS_TOKEN: 'Bearer t' }, ACTOR)
        const input = vi.mocked(createVaultItem).mock.calls[0][1] as { kind: string; env: Record<string, string>; mcpServers: { headers: Record<string, string> }[] }
        expect(input.kind).toBe('mcp')
        expect(Object.values(input.env)).toEqual(['Bearer t'])
        expect(input.mcpServers[0].headers.Authorization).toMatch(/^\$\{VAULT_DOCS_AUTHORIZATION\}$/)
    })

    it('makes a custom MCP server whose address the form fills, never a sign-in', async () => {
        const target = { name: 'Docs', mcpServer: { url: 'https://docs.acme.test/mcp', headers: [], params: [{ param: 'api_key', key: 'DOCS_TOKEN' }] } }
        await expect(saveSecretsToVault(target, {}, ACTOR)).rejects.toMatchObject({ code: 'vaultHeaderValueMissing' })
        await saveSecretsToVault(target, { DOCS_TOKEN: 't' }, ACTOR)
        const input = vi.mocked(createVaultItem).mock.calls[0][1]
        expect(input.env).toEqual({ VAULT_DOCS_API_KEY: 't' })
        expect(input.mcpServers).toEqual([{ name: 'docs', url: 'https://docs.acme.test/mcp?api_key=${VAULT_DOCS_API_KEY}', headers: {} }])
        expect(input).not.toHaveProperty('oauth')
    })

    it('replaces the one key of an entry, whatever the form named it', async () => {
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-openai', kind: 'secret', envKeys: ['OPENAI_KEY'], mcpServers: [] } as never)
        await saveSecretsToVault({ entryId: 'item-openai' }, { OPENAI_API_KEY: 'sk-2' }, ACTOR)
        expect(updateVaultItemEnv).toHaveBeenCalledWith({}, 'item-openai', { set: { OPENAI_KEY: 'sk-2' } })
    })

    // RER-1015: the address reads the variable as it is, so a key with `+` or `&` has to be stored encoded.
    it('replaces the key of an address encoded, a header key as typed', async () => {
        const mcpServers = [{ name: 'docs', url: 'https://docs.acme.test/mcp?api_key=${VAULT_DOCS_API_KEY}', headers: { 'X-Team': '${VAULT_DOCS_X_TEAM}' }, env: {}, args: [] }]
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-docs', kind: 'mcp', envKeys: ['VAULT_DOCS_API_KEY', 'VAULT_DOCS_X_TEAM'], mcpServers } as never)
        await saveSecretsToVault({ entryId: 'item-docs' }, { VAULT_DOCS_API_KEY: 'a+b&c', VAULT_DOCS_X_TEAM: 't+1' }, ACTOR)
        expect(updateVaultItemEnv).toHaveBeenCalledWith({}, 'item-docs', { set: { VAULT_DOCS_API_KEY: 'a%2Bb%26c', VAULT_DOCS_X_TEAM: 't+1' } })
    })

    // RER-1677: the scheme of an Authorization header lives in its variable, which the hub never reads: the box puts it back.
    it('asks the box to keep the scheme of an Authorization header read whole, and only of it', async () => {
        vi.mocked(supportsVaultKeepScheme).mockResolvedValueOnce(true)
        const mcpServers = [{ name: 'tarkle', url: 'https://mcp.tarkle.tech/mcp', headers: { Authorization: '${VAR}', 'X-Team': '${TEAM}' }, env: {}, args: [] }]
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-mcp', kind: 'mcp', envKeys: ['VAR', 'TEAM'], mcpServers } as never)
        await saveSecretsToVault({ entryId: 'item-mcp' }, { VAR: ' tk_new ', TEAM: 't1' }, ACTOR)
        expect(updateVaultItemEnv).toHaveBeenCalledWith({}, 'item-mcp', { set: { VAR: 'tk_new', TEAM: 't1' }, keepScheme: ['VAR'] })
    })

    // An older box: the hub adds `Bearer ` itself.
    const pastes = [['${VAR}', ' tk_new ', 'Bearer tk_new'], ['${VAR}', 'Bearer tk_new', 'Bearer tk_new'], ['${VAR}', 'Basic dXNlcjpwYXNz', 'Basic dXNlcjpwYXNz'], ['Bearer ${VAR}', 'tk_new', 'tk_new']]
    it.each(pastes)('replaces the key of an Authorization header %s pasted as %j with %j', async (header, pasted, kept) => {
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-mcp', kind: 'mcp', envKeys: ['VAR'], mcpServers: [{ name: 'tarkle', url: 'https://mcp.tarkle.tech/mcp', headers: { Authorization: header }, env: {}, args: [] }] } as never)
        await saveSecretsToVault({ entryId: 'item-mcp' }, { TARKLE_API_KEY: pasted }, ACTOR)
        expect(updateVaultItemEnv).toHaveBeenCalledWith({}, 'item-mcp', { set: { VAR: kept } })
    })

    it('gives a server started by command with no key yet the one its package reads, never a remote one (RER-1191)', async () => {
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-remote', kind: 'mcp', envKeys: [], mcpServers: [{ name: 'docs', url: 'https://docs.acme.test/mcp' }] } as never)
        await expect(saveSecretsToVault({ entryId: 'item-remote' }, { DOCS_TOKEN: 'x' }, ACTOR)).rejects.toThrow('other keys')
        const stdio = [{ name: 'hostinger', command: 'hostinger-api-mcp', headers: {}, env: {} }]
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-stdio', kind: 'mcp', envKeys: [], mcpServers: stdio } as never)
        await saveSecretsToVault({ entryId: 'item-stdio' }, { HOSTINGER_API_TOKEN: 'tok' }, ACTOR)
        expect(updateVaultItemEnv).toHaveBeenCalledWith({}, 'item-stdio', { set: { HOSTINGER_API_TOKEN: 'tok' } })
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-stdio', kind: 'mcp', envKeys: ['HOSTINGER_API_TOKEN'], mcpServers: stdio } as never)
        await saveSecretsToVault({ entryId: 'item-stdio' }, { HOSTINGER_API_URL: 'u' }, ACTOR)
        expect(updateVaultItemEnv).toHaveBeenLastCalledWith({}, 'item-stdio', { set: { HOSTINGER_API_URL: 'u' } })
    })

    // RER-1737: the old guidance left the key in a separate secret of the same name, lent to the same coworker.
    it('says which coworker already gets a key added to a server started by command', async () => {
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-discord', kind: 'mcp', envKeys: [], mcpServers: [{ name: 'discord', command: 'discord-mcp', headers: {}, env: {} }] } as never)
        const clash = (agentId: string) => new EngineRequestError(`rerun-engine PATCH /vault/item-discord/env failed: 409 ${JSON.stringify({ error: 'x', conflicts: [{ agentId, itemId: 'item-secret', kind: 'env', name: 'DISCORD_TOKEN' }] })}`, 409)
        vi.mocked(updateVaultItemEnv).mockRejectedValueOnce(clash('e-alice'))
        await expect(saveSecretsToVault({ entryId: 'item-discord' }, { DISCORD_TOKEN: 'tok' }, ACTOR)).rejects.toThrow('Alice already gets DISCORD_TOKEN')
        vi.mocked(updateVaultItemEnv).mockRejectedValueOnce(clash('*'))
        await expect(saveSecretsToVault({ entryId: 'item-discord' }, { DISCORD_TOKEN: 'tok' }, ACTOR)).rejects.toThrow('Every coworker already gets DISCORD_TOKEN')
    })

    it('replaces the one key of a server started by command whose form put it behind a variable', async () => {
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-form', kind: 'mcp', envKeys: ['VAULT_H_TOKEN'], mcpServers: [{ name: 'h', command: 'h-mcp', headers: {}, env: { TOKEN: '${VAULT_H_TOKEN}' } }] } as never)
        await saveSecretsToVault({ entryId: 'item-form' }, { TOKEN: 'z' }, ACTOR)
        expect(updateVaultItemEnv).toHaveBeenCalledWith({}, 'item-form', { set: { VAULT_H_TOKEN: 'z' } })
    })

    it('refuses keys an entry of several does not hold, and the key of an app', async () => {
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-two', kind: 'secret', envKeys: ['A_KEY', 'B_KEY'] } as never)
        await expect(saveSecretsToVault({ entryId: 'item-two' }, { C_KEY: 'x' }, ACTOR)).rejects.toThrow('other keys')
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-app', kind: 'service', envKeys: ['NOTION_TOKEN'] } as never)
        await expect(saveSecretsToVault({ entryId: 'item-app' }, { NOTION_TOKEN: 'x' }, ACTOR)).rejects.toThrow('other keys')
        expect(updateVaultItemEnv).not.toHaveBeenCalled()
    })
})

describe('replaceSecretValues (RER-1640)', () => {
    it('replaces only the variables of the secret it is sent, as typed', async () => {
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-wp', kind: 'secret', envKeys: ['WP_USER', 'WP_APP_PASSWORD'], mcpServers: [] } as never)
        await replaceSecretValues('item-wp', { WP_USER: ' admin2 ' })
        expect(updateVaultItemEnv).toHaveBeenCalledWith({}, 'item-wp', { set: { WP_USER: ' admin2 ' } })
    })

    it('refuses a variable the secret does not hold, even when it holds a single one', async () => {
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-openai', kind: 'secret', envKeys: ['OPENAI_API_KEY'], mcpServers: [] } as never)
        await expect(replaceSecretValues('item-openai', { OTHER_KEY: 'x' })).rejects.toThrow('other keys')
        expect(updateVaultItemEnv).not.toHaveBeenCalled()
    })

    it('refuses any entry that is not a secret, even with a variable it holds', async () => {
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-stdio', kind: 'mcp', envKeys: ['HOSTINGER_API_TOKEN'], mcpServers: [{ name: 'hostinger', command: 'hostinger-api-mcp', headers: {}, env: {} }] } as never)
        await expect(replaceSecretValues('item-stdio', { HOSTINGER_API_TOKEN: 'tok' })).rejects.toThrow('other keys')
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-app', kind: 'service', envKeys: ['NOTION_TOKEN'], mcpServers: [] } as never)
        await expect(replaceSecretValues('item-app', { NOTION_TOKEN: 'x' })).rejects.toThrow('other keys')
        expect(updateVaultItemEnv).not.toHaveBeenCalled()
    })
})
