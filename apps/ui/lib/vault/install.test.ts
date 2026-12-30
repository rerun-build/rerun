import { beforeEach, describe, expect, it, vi } from 'vitest'

import { attachVaultItem, createVaultItem, deleteVaultToken, getVaultItem, patchVaultItem, updateVaultItemEnv } from '@/lib/engine/vault-client'
import { serviceManifestSchema } from '@/lib/services/manifest'
import { compileServiceParts } from '@/lib/services/compiler'
import { VAULT_AGENT_REF, accountSkillsOf, compileIntoVault, vaultSkills } from './install'

vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: vi.fn() }))
vi.mock('@/lib/composio/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/composio/client')>()), deleteConnectedAccount: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({ createSkill: vi.fn(), deleteMcpToken: vi.fn(), deleteSkill: vi.fn(), listSkills: vi.fn(), patchMcpServers: vi.fn(), updateAgentKeys: vi.fn(), updateSkill: vi.fn() }))
vi.mock('@/lib/engine/vault-client', () => ({
    createVaultItem: vi.fn(async (_conn: unknown, input: Record<string, unknown>) => ({ id: 'new-item', ...input })),
    patchVaultItem: vi.fn(async () => ({ id: 'item-1', agentIds: [], sharedWithAll: false })),
    getVaultItem: vi.fn(async () => ({ id: 'item-1', agentIds: ['engine-agent'], authMethodId: 'api-token', envKeys: ['RERUN_SVC_ATLASSIAN_ATLASSIAN_API_TOKEN'] })),
    attachVaultItem: vi.fn(async () => ({ id: 'item-1', agentIds: ['engine-agent'], sharedWithAll: false })),
    updateVaultItemEnv: vi.fn(),
    deleteVaultToken: vi.fn(),
}))

const conn = { baseUrl: 'https://engine.test', apiKey: null }

const manifest = serviceManifestSchema.parse({
    name: 'Atlassian',
    slug: 'atlassian',
    summary: 's',
    description: 'd',
    category: 'dev',
    skills: [
        { name: 'Jira triage', description: 'How', body: 'Use the tools for ${input.ATLASSIAN_EMAIL}.' },
        { name: 'Jira triage', description: 'Duplicate', body: 'Ignored.' },
    ],
    authMethods: [
        {
            id: 'api-token',
            kind: 'key',
            label: 'API token',
            inputs: [
                { key: 'ATLASSIAN_EMAIL', label: 'Email', type: 'text', required: true, secret: false },
                { key: 'ATLASSIAN_API_TOKEN', label: 'Token', type: 'password', required: true, secret: true },
            ],
            mcpServers: [{ name: 'atlassian', transport: 'http', url: 'https://mcp.atlassian.test/v1', headers: { Authorization: 'Bearer ${input.ATLASSIAN_API_TOKEN}', 'x-agent': '${agent.id}' } }],
        },
    ],
})
const values = { ATLASSIAN_EMAIL: 'ops@acme.test', ATLASSIAN_API_TOKEN: 'tok-secret' }

beforeEach(() => vi.clearAllMocks())

describe('compileServiceParts', () => {
    it("writes no coworker's id into a Vault item, and keeps every secret out of its servers", () => {
        const parts = compileServiceParts(manifest, values, 'api-token', VAULT_AGENT_REF)
        expect(parts.servers[0].headers).toEqual({ Authorization: 'Bearer ${RERUN_SVC_ATLASSIAN_ATLASSIAN_API_TOKEN}', 'x-agent': '${RERUN_AGENT_ID}' })
        expect(parts.env).toEqual({ RERUN_SVC_ATLASSIAN_ATLASSIAN_API_TOKEN: 'tok-secret' })
        expect(parts.config).toEqual({ ATLASSIAN_EMAIL: 'ops@acme.test' })
        expect(parts.status).toBe('active')
        expect(JSON.stringify(parts.servers)).not.toContain('tok-secret')
    })

    it('suffixes the servers and variables of an extra account', () => {
        const parts = compileServiceParts(manifest, values, 'api-token', VAULT_AGENT_REF, { instanceId: 'k3x9ab' })
        expect(parts.servers[0].name).toBe('atlassian-k3x9ab')
        expect(Object.keys(parts.env)).toEqual(['RERUN_SVC_ATLASSIAN_K3X9AB_ATLASSIAN_API_TOKEN'])
    })
})

const clay = serviceManifestSchema.parse({
    name: 'Clay',
    slug: 'clay',
    skills: [
        { name: 'clay-usage', description: 'How to use Clay', body: 'POST to $CLAY_WEBHOOK_URL with `CLAY_API_KEY`.' },
        { name: 'clay-writing', description: 'How to write', body: 'Short sentences.' },
    ],
    inputs: ['CLAY_WEBHOOK_URL', 'CLAY_API_KEY'].map(key => ({ key, label: key, secret: true, required: true })),
    envKeys: ['CLAY_WEBHOOK_URL', 'CLAY_API_KEY'].map(key => ({ key, fromInput: key })),
})
const clayValues = { CLAY_WEBHOOK_URL: 'https://hook.test', CLAY_API_KEY: 'sk' }

describe('a skill that speaks of one account', () => {
    it('is the catalog one for the only account', () => {
        expect(compileServiceParts(clay, clayValues, undefined, VAULT_AGENT_REF).skills).toEqual(clay.skills)
    })

    it('has a copy per extra account, with its variables and whose it is, next to the shared ones', () => {
        const { skills, env } = compileServiceParts(clay, clayValues, undefined, VAULT_AGENT_REF, { instanceId: 'k3x9ab', label: 'Clay 2' })
        expect(Object.keys(env)).toEqual(['CLAY_WEBHOOK_URL_K3X9AB', 'CLAY_API_KEY_K3X9AB'])
        expect(skills[0]).toMatchObject({ name: 'clay-usage-k3x9ab', body: 'POST to $CLAY_WEBHOOK_URL_K3X9AB with `CLAY_API_KEY_K3X9AB`.' })
        expect(skills[0].description).toMatch(/^How to use Clay\. For the Clay account "Clay 2" only: .* ask before acting\.$/)
        expect(skills[1]).toEqual(clay.skills[1])
    })

    it('quotes the values of its own account', () => {
        const { skills } = compileServiceParts(manifest, { ...values, ATLASSIAN_EMAIL: 'sales@acme.test' }, 'api-token', VAULT_AGENT_REF, { instanceId: 'k3x9ab', label: 'Sales' })
        expect(skills[0]).toMatchObject({ name: 'Jira triage-k3x9ab', body: 'Use the tools for sales@acme.test.' })
    })

    const held = { config: {}, skills: [{ slug: 'clay-usage', name: 'clay-usage', description: '', body: 'x' }] }

    it('follows the name given to the account, the first one included', () => {
        const extra = accountSkillsOf(clay, { ...held, instanceId: 'k3x9ab', label: 'Clay 2', customLabel: 'Sales' })
        expect(extra?.[0]).toMatchObject({ slug: 'clay-usage-k3x9ab', description: expect.stringContaining('account "Sales"') })
        const base = accountSkillsOf(clay, { ...held, label: 'Writer', customLabel: 'Ops' })
        expect(base?.[0]).toMatchObject({ slug: 'clay-usage', body: clay.skills[0].body, description: expect.stringContaining('account "Ops"') })
        expect(accountSkillsOf(clay, { ...held, label: 'Writer' })?.[0].description).toBe('How to use Clay')
    })

    it('leaves alone an app whose skills speak of no account', () => {
        const plain = serviceManifestSchema.parse({ ...clay, authMethods: [], skills: [clay.skills[1]] })
        expect(accountSkillsOf(plain, { ...held, instanceId: 'k3x9ab' })).toBeNull()
        expect(accountSkillsOf(clay, { ...held, skills: [], instanceId: 'k3x9ab' })).toBeNull()
    })
})

describe('compileIntoVault', () => {
    it('creates an item attached to the coworker installing it, with its secrets beside it', async () => {
        const { item, toolNames } = await compileIntoVault({ conn, manifest, values, authMethodId: 'api-token', engineAgentId: 'engine-agent', createdBy: 'user-1' })
        expect(toolNames).toEqual(['atlassian'])
        expect(item.id).toBe('new-item')
        const input = vi.mocked(createVaultItem).mock.calls[0][1]
        expect(input).toMatchObject({ kind: 'service', slug: 'atlassian', name: 'Atlassian', status: 'active', authMethodId: 'api-token', agentIds: ['engine-agent'], createdBy: 'user-1', env: { RERUN_SVC_ATLASSIAN_ATLASSIAN_API_TOKEN: 'tok-secret' } })
        expect(input.skills).toEqual([{ slug: 'jira-triage', name: 'Jira triage', description: 'How', body: 'Use the tools for ops@acme.test.' }])
        expect(input).not.toHaveProperty('oauth')
    })

    it('compiles an existing item again in place, attaching the coworker that was not on it', async () => {
        vi.mocked(patchVaultItem).mockResolvedValue({ id: 'item-1', agentIds: ['other'], sharedWithAll: false } as never)
        await compileIntoVault({ conn, manifest, values, authMethodId: 'api-token', itemId: 'item-1', engineAgentId: 'engine-agent' })
        expect(updateVaultItemEnv).toHaveBeenCalledWith(conn, 'item-1', { set: { RERUN_SVC_ATLASSIAN_ATLASSIAN_API_TOKEN: 'tok-secret' }, remove: [] })
        expect(patchVaultItem).toHaveBeenCalledWith(conn, 'item-1', expect.objectContaining({ status: 'active', oauth: null, managed: null, composio: null, app: null }))
        expect(attachVaultItem).toHaveBeenCalledWith(conn, 'item-1', 'engine-agent')
        expect(getVaultItem).toHaveBeenCalled()
        expect(createVaultItem).not.toHaveBeenCalled()
    })

    it('keeps the Composio account an entry is connected to', async () => {
        const gmail = serviceManifestSchema.parse({ slug: 'gmail', name: 'Gmail', authMethods: [{ id: 'composio', kind: 'composio', composio: { toolkit: 'gmail', authConfigId: 'ac_1' }, mcpServers: [{ name: 'gmail', transport: 'http', url: 'https://rerun.test/api/mcp/composio/gmail' }] }] })
        const held = { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_1', userId: 'local_agent_x' }
        vi.mocked(getVaultItem).mockResolvedValueOnce({ id: 'item-1', agentIds: [], authMethodId: 'composio', envKeys: [], composio: held } as never)
        const { composio } = await compileIntoVault({ conn, manifest: gmail, values: {}, itemId: 'item-1' })
        expect(patchVaultItem).toHaveBeenCalledWith(conn, 'item-1', expect.objectContaining({ status: 'needs_auth', composio: held }))
        expect(composio).toEqual({ toolkit: 'gmail', serverName: 'gmail' })
    })

    // RER-710: the scopes a call was refused for are asked again at every sign-in of the entry.
    it('keeps the scopes a call was refused for while the entry signs in at the same address', async () => {
        const plutus = serviceManifestSchema.parse({ slug: 'plutusdoc', name: 'PlutusDoc', authMethods: [{ id: 'oauth', kind: 'oauth', mcpServers: [{ name: 'plutusdoc', transport: 'http', url: 'https://www.plutusdoc.test/api/mcp', oauth: {} }] }] })
        const held = { serverName: 'plutusdoc', url: 'https://www.plutusdoc.test/api/mcp', extraScopes: ['documents:write'], missingScopes: ['documents:write'] }
        vi.mocked(getVaultItem).mockResolvedValueOnce({ id: 'item-1', agentIds: [], authMethodId: 'oauth', envKeys: [], oauth: held } as never)
        await compileIntoVault({ conn, manifest: plutus, values: {}, itemId: 'item-1' })
        expect(patchVaultItem).toHaveBeenCalledWith(conn, 'item-1', expect.objectContaining({ oauth: held }))

        vi.mocked(getVaultItem).mockResolvedValueOnce({ id: 'item-1', agentIds: [], authMethodId: 'oauth', envKeys: [], tokens: [], oauth: { ...held, url: 'https://old.plutusdoc.test/mcp' } } as never)
        await compileIntoVault({ conn, manifest: plutus, values: {}, itemId: 'item-1' })
        expect(patchVaultItem).toHaveBeenLastCalledWith(conn, 'item-1', expect.objectContaining({ oauth: { serverName: 'plutusdoc', url: 'https://www.plutusdoc.test/api/mcp' } }))
    })

    it('keeps Ask before posting as the person left it', async () => {
        const x = serviceManifestSchema.parse({ slug: 'x', name: 'X', authMethods: [{ id: 'managed', kind: 'managed', managed: { provider: 'x' }, mcpServers: [{ name: 'x', transport: 'http', url: 'https://rerun.test/api/mcp/managed/x', askBeforeWriting: true }] }] })
        vi.mocked(getVaultItem).mockResolvedValueOnce({ id: 'item-1', agentIds: [], authMethodId: 'managed', envKeys: [], mcpServers: [{ name: 'x', askBeforeWriting: false }] } as never)
        await compileIntoVault({ conn, manifest: x, values: {}, itemId: 'item-1' })
        expect(vi.mocked(patchVaultItem).mock.lastCall?.[2].mcpServers).toMatchObject([{ name: 'x', askBeforeWriting: false }])

        await compileIntoVault({ conn, manifest: x, values: {} })
        expect(vi.mocked(createVaultItem).mock.lastCall?.[1].mcpServers).toMatchObject([{ name: 'x', askBeforeWriting: true }])
    })

    it('keeps Ask before posting switched on for an app whose catalog entry never asks', async () => {
        const docs = serviceManifestSchema.parse({ slug: 'docs', name: 'Docs', mcpServers: [{ name: 'docs', transport: 'http', url: 'https://docs.test/mcp' }] })
        vi.mocked(getVaultItem).mockResolvedValueOnce({ id: 'item-1', agentIds: [], authMethodId: 'default', envKeys: [], mcpServers: [{ name: 'docs', askBeforeWriting: true }] } as never)
        await compileIntoVault({ conn, manifest: docs, values: {}, itemId: 'item-1' })
        expect(vi.mocked(patchVaultItem).mock.lastCall?.[2].mcpServers).toMatchObject([{ name: 'docs', askBeforeWriting: true }])

        await compileIntoVault({ conn, manifest: docs, values: {} })
        expect(vi.mocked(createVaultItem).mock.lastCall?.[1].mcpServers?.[0]).not.toHaveProperty('askBeforeWriting')
        expect(vi.mocked(createVaultItem).mock.lastCall?.[1]).not.toHaveProperty('askBeforeWriting')
    })

    it('gives Ask before posting back to an entry a refused key emptied of its servers', async () => {
        const docs = serviceManifestSchema.parse({ slug: 'docs', name: 'Docs', mcpServers: [{ name: 'docs', transport: 'http', url: 'https://docs.test/mcp' }] })
        vi.mocked(getVaultItem).mockResolvedValueOnce({ id: 'item-1', agentIds: [], authMethodId: 'default', envKeys: [], mcpServers: [], askBeforeWriting: true } as never)
        await compileIntoVault({ conn, manifest: docs, values: {}, itemId: 'item-1' })
        expect(vi.mocked(patchVaultItem).mock.lastCall?.[2]).toMatchObject({ askBeforeWriting: true, mcpServers: [{ name: 'docs', askBeforeWriting: true }] })
    })

    it('holds a server the catalog renamed or added when the entry asks', async () => {
        const docs = serviceManifestSchema.parse({ slug: 'docs', name: 'Docs', mcpServers: [{ name: 'docs-read', transport: 'http', url: 'https://docs.test/read' }, { name: 'docs-write', transport: 'http', url: 'https://docs.test/write' }] })
        vi.mocked(getVaultItem).mockResolvedValueOnce({ id: 'item-1', agentIds: [], authMethodId: 'default', envKeys: [], mcpServers: [{ name: 'docs', askBeforeWriting: true }] } as never)
        await compileIntoVault({ conn, manifest: docs, values: {}, itemId: 'item-1' })
        expect(vi.mocked(patchVaultItem).mock.lastCall?.[2]).toMatchObject({
            askBeforeWriting: true,
            mcpServers: [
                { name: 'docs-read', askBeforeWriting: true },
                { name: 'docs-write', askBeforeWriting: true },
            ],
        })
    })

    it('drops the variables of the method it was compiled with before', async () => {
        vi.mocked(getVaultItem).mockResolvedValueOnce({ id: 'item-1', agentIds: [], authMethodId: 'oauth', envKeys: ['OLD_TOKEN', 'RERUN_SVC_ATLASSIAN_ATLASSIAN_API_TOKEN'] } as never)
        await compileIntoVault({ conn, manifest, values, authMethodId: 'api-token', itemId: 'item-1' })
        expect(updateVaultItemEnv).toHaveBeenCalledWith(conn, 'item-1', { set: { RERUN_SVC_ATLASSIAN_ATLASSIAN_API_TOKEN: 'tok-secret' }, remove: ['OLD_TOKEN'] })
    })

    it('keeps the secret held when the form leaves it blank', async () => {
        await compileIntoVault({ conn, manifest, values: { ATLASSIAN_EMAIL: 'ops@acme.test' }, authMethodId: 'api-token', itemId: 'item-1' })
        expect(updateVaultItemEnv).not.toHaveBeenCalled()
    })

    describe('an app at an address the person types', () => {
        const SITE = { key: 'SITE', label: 'Site', type: 'text', required: true, secret: false }
        const wordpress = serviceManifestSchema.parse({
            slug: 'wordpress',
            name: 'WordPress',
            authMethods: [
                { id: 'key', kind: 'key', inputs: [SITE, { key: 'API_KEY', label: 'Key', type: 'password', required: false, secret: true }], mcpServers: [{ name: 'wordpress', transport: 'http', url: '${input.SITE}/mcp', headers: { 'X-Key': '${input.API_KEY}' } }] },
                { id: 'oauth', kind: 'oauth', inputs: [SITE], mcpServers: [{ name: 'wordpress', transport: 'http', url: '${input.SITE}/mcp', oauth: {} }] },
            ],
        })
        const KEY = 'RERUN_SVC_WORDPRESS_API_KEY'
        const url = 'https://blog.acme.test/mcp'
        const held = { id: 'item-1', agentIds: [], config: { SITE: 'https://blog.acme.test' }, mcpServers: [{ name: 'wordpress', url, args: [], env: {}, headers: {} }] }
        const withKey = { ...held, authMethodId: 'key', envKeys: [KEY], tokens: [] }
        const signedIn = { ...held, authMethodId: 'oauth', envKeys: [], tokens: ['wordpress'], oauth: { serverName: 'wordpress', url } }
        const compileAt = (site: string, authMethodId: string) => compileIntoVault({ conn, manifest: wordpress, values: { SITE: site }, authMethodId, itemId: 'item-1' })

        it('keeps a key left blank at the same host, and removes it at another', async () => {
            vi.mocked(getVaultItem).mockResolvedValueOnce(withKey as never)
            await compileAt('https://blog.acme.test', 'key')
            expect(updateVaultItemEnv).not.toHaveBeenCalled()

            vi.mocked(getVaultItem).mockResolvedValueOnce(withKey as never)
            await compileAt('https://shop.acme.test', 'key')
            expect(updateVaultItemEnv).toHaveBeenCalledWith(conn, 'item-1', { set: {}, remove: [KEY] })
        })

        it('takes an address with a variable in front of its host for another host', async () => {
            vi.mocked(getVaultItem).mockResolvedValueOnce(withKey as never)
            await compileAt('https://${TEAM}@blog.acme.test', 'key')
            expect(updateVaultItemEnv).toHaveBeenCalledWith(conn, 'item-1', { set: {}, remove: [KEY] })
        })

        it('keeps the sign-in at the same address, and forgets it at another', async () => {
            vi.mocked(getVaultItem).mockResolvedValueOnce(signedIn as never)
            await compileAt('https://blog.acme.test', 'oauth')
            expect(deleteVaultToken).not.toHaveBeenCalled()

            vi.mocked(getVaultItem).mockResolvedValueOnce(signedIn as never)
            await compileAt('https://shop.acme.test', 'oauth')
            expect(deleteVaultToken).toHaveBeenCalledWith(conn, 'item-1', 'wordpress')
        })
    })
})

describe('vaultSkills', () => {
    it('slugs a skill the way the engine would, and drops an empty or repeated one', () => {
        expect(vaultSkills([{ name: 'Gmail: How-to', description: '', body: 'x' }, { name: 'Gmail how to', description: '', body: 'y' }, { name: 'Empty', description: '', body: '  ' }])).toEqual([
            { slug: 'gmail-how-to', name: 'Gmail: How-to', description: '', body: 'x' },
        ])
    })
})
