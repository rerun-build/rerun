import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'
import { runTool } from '../__fixtures__/run-tool.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-self-mcp-'))
process.env.RERUN_API_KEY = ''

type Probe = { ok: boolean; transport: string; toolNames: string[]; error?: string }

const mocks = vi.hoisted(() => ({
    probes: new Map<string, Probe>(),
    probed: [] as Array<{ agentId: string; name: string; env: Record<string, string> }>,
    auth: {
        discoverDeviceAuth: vi.fn(),
        startDeviceFlow: vi.fn(),
        pollDeviceToken: vi.fn(),
        savePending: vi.fn(),
        loadPending: vi.fn(),
        clearPending: vi.fn(),
        clearToken: vi.fn(),
        saveToken: vi.fn(),
    },
}))

vi.mock('../mcp.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../mcp.js')>()),
    probeMcp: async (agentId: string, server: { name: string }, env: Record<string, string>) => {
        mocks.probed.push({ agentId, name: server.name, env })
        return mocks.probes.get(server.name) ?? { ok: true, transport: 'http', toolNames: [] }
    },
}))

vi.mock('../mcp-auth.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../mcp-auth.js')>()),
    ...mocks.auth,
}))

const { beforeEach, describe, expect, it } = await import('vitest')
const { mkdir, readFile, rm, writeFile } = await import('node:fs/promises')
const { selfTools } = await import('./self.js')
const { MCP_LEFT_OUT_NOTE } = await import('../mcp-index.js')
const { agentConfigSchema } = await import('../../agents/types.js')
const { writeAgentConfig } = await import('../../agents/config-write.js')
const { getAgent } = await import('../../agents/registry.js')
const { agentDir, configPath, soulPath, workspaceDir } = await import('../../config/paths.js')
const { createVaultItem, deleteVaultItem } = await import('../../vault/store.js')

const id = 'self-mcp-agent'
const agentEnv = { LINEAR_KEY: 'k' }

function ctxWith(selfImprovement: Record<string, boolean> = {}) {
    return { agent: { id, env: agentEnv, config: agentConfigSchema.parse({ name: 'self', selfImprovement }) } } as any
}

async function call(name: string, args: Record<string, unknown>, ctx = ctxWith()): Promise<string> {
    return (await runTool(selfTools(ctx)[name], args, { toolCallId: 'c', messages: [] })) as string
}

async function storedServers() {
    return agentConfigSchema.parse(JSON.parse(await readFile(configPath(id), 'utf8'))).mcpServers
}

async function seedServers(servers: Array<Record<string, unknown>>) {
    await writeAgentConfig(id, agentConfigSchema.parse({ name: 'self', mcpServers: servers }))
}

beforeEach(async () => {
    mocks.probes.clear()
    mocks.probed.length = 0
    for (const fn of Object.values(mocks.auth)) fn.mockReset()
    await mkdir(agentDir(id), { recursive: true })
    await writeFile(soulPath(id), 'Old soul\n', 'utf8')
    await seedServers([])
})

describe('selfTools gating', () => {
    it('leaves soul_update out when soul edits are off', () => {
        expect(selfTools(ctxWith({ allowSoulEdit: false })).soul_update).toBeUndefined()
        expect(selfTools(ctxWith()).soul_update).toBeDefined()
    })

    it('leaves every MCP tool out when tool installs are off', () => {
        const names = Object.keys(selfTools(ctxWith({ allowToolInstall: false })))
        expect(names.sort()).toEqual(['soul_update', 'verbosity_set'])
    })

    it('offers the sign-in card with the MCP tools', () => {
        expect(selfTools(ctxWith()).request_mcp_sign_in).toBeDefined()
    })
})

describe('soul_update', () => {
    it('writes the trimmed soul and reloads the agent', async () => {
        await getAgent(id)
        const out = await call('soul_update', { soul: '  # New soul\nI help.  \n\n', reason: 'The user renamed me.' })
        expect(out).toBe('Soul updated (The user renamed me.). It takes effect from your next message onward.')
        expect(await readFile(soulPath(id), 'utf8')).toBe('# New soul\nI help.\n')
        expect((await getAgent(id)).soul).toBe('# New soul\nI help.\n')
    })
})

describe('mcp_register', () => {
    const register = (args: Record<string, unknown>) => call('mcp_register', { args: [], headers: {}, ...args })

    it('refuses the name of the builtin bridge without probing', async () => {
        const out = await register({ name: 'rerun', url: 'https://x.example/mcp' })
        expect(out).toMatch(/"rerun" is reserved/)
        expect(out).toMatch(/\nNothing was saved\.$/)
        expect(mocks.probed).toHaveLength(0)
        expect(await storedServers()).toEqual([])
    })

    it('refuses a server on a linked computer to a coworker that does not reach them', async () => {
        const ctx = { agent: { id, env: agentEnv, config: agentConfigSchema.parse({ name: 'self', tools: { remoteComputers: false } }) } } as any
        const out = await call('mcp_register', { name: 'resolve', command: 'resolve-mcp', args: [], headers: {}, runsOn: '#studio-pc' }, ctx)
        expect(out).toMatch(/^You do not reach the linked computers/)
        expect(out).toMatch(/\nNothing was saved\.$/)
        expect(mocks.probed).toHaveLength(0)
        expect(await storedServers()).toEqual([])
    })

    it('refuses a name providers would reject', async () => {
        const out = await register({ name: 'my server', url: 'https://x.example/mcp' })
        expect(out).toContain('MCP server name "my server" is invalid')
        expect(out).toMatch(/\nNothing was saved\.$/)
        expect(mocks.probed).toHaveLength(0)
    })

    it('saves nothing when the server cannot be reached', async () => {
        mocks.probes.set('linear', { ok: false, transport: 'sse', toolNames: [], error: 'ECONNREFUSED' })
        const out = await register({ name: 'linear', url: 'https://l.example/sse' })
        expect(out).toBe('Could not connect to MCP server "linear" via sse: ECONNREFUSED\nNothing was saved. Fix the url, transport, or auth headers and try again.')
        expect(await storedServers()).toEqual([])
    })

    it('saves a server that answers 401 and hands the sign-in to request_mcp_sign_in', async () => {
        mocks.probes.set('linear', { ok: false, transport: 'http', toolNames: [], error: 'HTTP 401' })
        const out = await register({ name: 'linear', url: 'https://l.example/mcp' })
        expect(out).toBe('Registered MCP server "linear" (http), but it requires sign-in. Call request_mcp_sign_in with name "linear" now, in the same message, and end your turn: the user gets a Connect card and you continue from their reply. Do not describe the sign-in steps yourself. Only if they skip it or say they cannot sign in, call mcp_login with name "linear".')
        expect((await storedServers()).map(s => s.name)).toEqual(['linear'])
    })

    it('saves nothing when the server turns down the key it was given', async () => {
        mocks.probes.set('seranking', { ok: false, transport: 'http', toolNames: [], error: 'API key provided via X-Api-Key failed validation. (HTTP 401)' })
        const out = await register({ name: 'seranking', url: 'https://api.seranking.com/mcp', headers: { 'X-Api-Key': '${SERANKING_API_KEY}' } })
        expect(out).toBe('Could not connect to MCP server "seranking" via http: the server rejected the credentials: API key provided via X-Api-Key failed validation. (HTTP 401)\nNothing was saved. Ask the user for a valid value with request_secret, then register it again.')
        expect(await storedServers()).toEqual([])
    })

    it('treats a 401 on a url carrying a variable as a turned-down key', async () => {
        mocks.probes.set('tool', { ok: false, transport: 'http', toolNames: [], error: 'HTTP 401' })
        const out = await register({ name: 'tool', url: 'https://t.example/mcp?key=${TOOL_KEY}' })
        expect(out).toMatch(/the server rejected the credentials/)
        expect(await storedServers()).toEqual([])
    })

    it('treats an auth error from a stdio server carrying a variable in its args as a turned-down key', async () => {
        mocks.probes.set('cli', { ok: false, transport: 'stdio', toolNames: [], error: 'Unauthorized: invalid token' })
        const out = await register({ name: 'cli', command: 'npx', args: ['some-mcp', '--token', '${TOOL_KEY}'] })
        expect(out).toMatch(/the server rejected the credentials/)
        expect(await storedServers()).toEqual([])
    })

    it('probes with the agent env, saves the server and lists its tools', async () => {
        mocks.probes.set('linear', { ok: true, transport: 'http', toolNames: ['search', 'create'] })
        const out = await register({ name: 'linear', url: 'https://l.example/mcp', headers: { Authorization: 'Bearer ${LINEAR_KEY}' } })
        expect(out).toBe('Connected and registered MCP server "linear" (http). 2 tools now available: linear_search, linear_create. They are active from your next message onward, no restart needed.')
        expect(mocks.probed).toEqual([{ agentId: id, name: 'linear', env: agentEnv }])
        expect(await storedServers()).toEqual([{ name: 'linear', url: 'https://l.example/mcp', args: [], env: {}, headers: { Authorization: 'Bearer ${LINEAR_KEY}' } }])
        expect((await getAgent(id)).config.mcpServers.map(s => s.name)).toEqual(['linear'])
    })

    it('replaces a server registered under the same name', async () => {
        await seedServers([{ name: 'linear', url: 'https://old.example/mcp' }, { name: 'other', command: 'npx' }])
        await register({ name: 'linear', url: 'https://new.example/mcp' })
        expect((await storedServers()).map(s => [s.name, s.url])).toEqual([
            ['linear', 'https://new.example/mcp'],
            ['other', undefined],
        ])
    })
})

describe('mcp_remove', () => {
    const remove = (name: string, ctx = ctxWith()) => call('mcp_remove', { name }, ctx)
    const NOT_YOURS = 'The server of another coworker is out of your reach: only that coworker, or the user from its Apps tab, removes it.\nNothing was removed.'
    const VAULT_REFUSAL = (name: string) =>
        `"${name}" comes from the workspace's Vault, so you cannot remove it yourself: ask the user to remove it from the Apps tab of this coworker, or from the Vault (workspace menu, Vault).\nNothing was removed.`

    it('takes the server out of the config with its sign-in, and leaves the others', async () => {
        await seedServers([{ name: 'linear', url: 'https://l.example/mcp' }, { name: 'other', command: 'npx' }])
        expect(await remove('linear')).toBe('Removed MCP server "linear", with its sign-in if it had one. Its tools are gone from your next message onward: do not call them again.')
        expect((await storedServers()).map(s => s.name)).toEqual(['other'])
        expect((await getAgent(id)).config.mcpServers.map(s => s.name)).toEqual(['other'])
        expect(mocks.auth.clearToken).toHaveBeenCalledWith(id, 'linear')
        expect(mocks.auth.clearPending).toHaveBeenCalledWith(id, 'linear')
    })

    it('names once each variable the server read, which stays', async () => {
        await seedServers([{ name: 'linear', url: 'https://l.example/mcp?team=${TEAM}', headers: { Authorization: 'Bearer ${LINEAR_KEY}', 'X-Key': '${LINEAR_KEY}' } }])
        expect(await remove('linear')).toContain('The variables it read are kept (TEAM, LINEAR_KEY): the user deletes them')
    })

    it('removes a server whose name is no longer accepted, and one that runs on a linked computer', async () => {
        await seedServers([{ name: 'my server', url: 'https://x.example/mcp' }, { name: 'resolve', command: 'resolve-mcp', runsOn: 'c1' }])
        await remove('my server')
        await remove('resolve')
        expect(await storedServers()).toEqual([])
    })

    it('refuses an unknown name and lists the servers it can remove', async () => {
        expect(await remove('ghost')).toBe(`You have no MCP server of your own named "ghost". You have none. ${NOT_YOURS}`)
        await seedServers([{ name: 'linear', url: 'https://l.example/mcp' }])
        expect(await remove('Linear')).toBe(`You have no MCP server of your own named "Linear". Yours: linear. ${NOT_YOURS}`)
        expect((await storedServers()).map(s => s.name)).toEqual(['linear'])
        expect(mocks.auth.clearToken).not.toHaveBeenCalled()
    })

    it('never reaches the server of another coworker', async () => {
        const other = 'self-mcp-other'
        await mkdir(agentDir(other), { recursive: true })
        await writeFile(soulPath(other), 'Soul\n', 'utf8')
        await writeAgentConfig(other, agentConfigSchema.parse({ name: 'other', mcpServers: [{ name: 'notion', url: 'https://n.example/mcp' }] }))
        expect(await remove('notion')).toMatch(/^You have no MCP server of your own named "notion"/)
        expect((await getAgent(other)).config.mcpServers.map(s => s.name)).toEqual(['notion'])
    })

    it.each([
        ['shared with every coworker', { sharedWithAll: true }],
        ['lent to it alone', { agentIds: [id] }],
    ])('refuses a server of the Vault %s, even over a copy of its own', async (_, access) => {
        await seedServers([{ name: 'docs', url: 'https://d.example/mcp' }])
        const item = await createVaultItem({ kind: 'mcp', name: 'Docs', ...access, mcpServers: [{ name: 'docs', url: 'https://d.example/mcp' }] })
        try {
            expect(await remove('docs')).toBe(VAULT_REFUSAL('docs'))
            expect(await remove('ghost')).toContain('You have none.')
            expect((await storedServers()).map(s => s.name)).toEqual(['docs'])
            expect(mocks.auth.clearToken).not.toHaveBeenCalled()
        } finally {
            await deleteVaultItem(item.id)
        }
    })

    it.each([
        ['a routine', { unattended: true }],
        ['a wake that works for someone', { unattended: true, permissions: new Set(['apps.connect']) }],
    ])('refuses in %s, where nobody asked for it', async (_, run) => {
        await seedServers([{ name: 'linear', url: 'https://l.example/mcp' }])
        expect(await remove('linear', Object.assign(ctxWith(), run))).toBe('Nobody is in the chat to ask for it, and a server is only removed when the user asks. Tell the user in your report.\nNothing was removed.')
        expect((await storedServers()).map(s => s.name)).toEqual(['linear'])
        expect(mocks.auth.clearToken).not.toHaveBeenCalled()
    })

    it('refuses the server of a catalog app and points to its uninstall, by the key of the account', async () => {
        const registryDir = resolve(workspaceDir(id), '.rerun')
        await mkdir(registryDir, { recursive: true })
        await writeFile(resolve(registryDir, 'services.json'), JSON.stringify({ services: { 'gmail@work01': { status: 'active', instanceId: 'work01', mcpServers: ['gmail-work'] } } }), 'utf8')
        try {
            await seedServers([{ name: 'gmail-work', url: 'https://hub.example/api/mcp/gmail' }])
            expect(await remove('gmail-work')).toBe('"gmail-work" is the server of the catalog app "gmail": uninstall the app with rerun_hub_service_uninstall, slug "gmail@work01", if that is what the user wants.\nNothing was removed.')
            const withoutHub = ctxWith()
            withoutHub.agent.config.tools.hub = false
            expect(await remove('gmail-work', withoutHub)).toContain('ask the user to uninstall the app from the Apps tab of this coworker.\nNothing was removed.')
            expect(await remove('ghost')).toContain('You have none.')
            expect((await storedServers()).map(s => s.name)).toEqual(['gmail-work'])
        } finally {
            await rm(registryDir, { recursive: true, force: true })
        }
    })
})

describe('mcp_login', () => {
    it('says an unknown server must be registered first', async () => {
        expect(await call('mcp_login', { name: 'ghost' })).toBe('No MCP server named "ghost" is registered. Register it first with mcp_register.')
    })

    it('refuses a stdio server', async () => {
        await seedServers([{ name: 'local', command: 'npx' }])
        expect(await call('mcp_login', { name: 'local' })).toBe('Server "local" is stdio-based and does not use OAuth sign-in.')
    })

    it('starts the device flow, stores it as pending and hands out the link', async () => {
        await seedServers([{ name: 'linear', url: 'https://l.example/mcp' }])
        const endpoints = { deviceEndpoint: 'https://a/authorize', tokenEndpoint: 'https://a/token' }
        const start = { deviceCode: 'dc', verificationUri: 'https://a/verify', interval: 5, expiresIn: 610 }
        mocks.auth.discoverDeviceAuth.mockResolvedValue(endpoints)
        mocks.auth.startDeviceFlow.mockResolvedValue(start)

        const out = await call('mcp_login', { name: 'linear' })

        expect(mocks.auth.discoverDeviceAuth).toHaveBeenCalledWith('https://l.example/mcp')
        expect(mocks.auth.savePending).toHaveBeenCalledWith(id, 'linear', { auth: endpoints, start, startedAt: expect.any(Number) })
        expect(out).toContain('open this URL and sign in to "linear":\nhttps://a/verify\n')
        expect(out).toContain('valid for about 10 minutes')
        expect(out).toContain('call mcp_login_complete with name "linear"')
    })

    it('reports a server that offers no device sign-in', async () => {
        await seedServers([{ name: 'linear', url: 'https://l.example/mcp' }])
        mocks.auth.discoverDeviceAuth.mockRejectedValue(new Error('this MCP server does not advertise a device-code OAuth flow'))
        expect(await call('mcp_login', { name: 'linear' })).toBe('Could not start sign-in for "linear": this MCP server does not advertise a device-code OAuth flow. Unless the user already skipped its Connect card, call request_mcp_sign_in with name "linear" and end your turn. If they did, tell them it can only be connected from that card or from the Apps panel of this coworker.')
        expect(mocks.auth.savePending).not.toHaveBeenCalled()
    })
})

describe('mcp_login_complete', () => {
    const pending = { auth: { deviceEndpoint: 'd', tokenEndpoint: 't' }, start: { deviceCode: 'dc', verificationUri: 'u', interval: 5, expiresIn: 900 }, startedAt: 1 }
    const token = { accessToken: 'tok', obtainedAt: 1 }

    it('asks for mcp_login first when nothing is pending', async () => {
        mocks.auth.loadPending.mockResolvedValue(null)
        expect(await call('mcp_login_complete', { name: 'linear' })).toBe('No pending sign-in for "linear". Call mcp_login first.')
    })

    it('polls for two minutes at most, stores the token, clears the pending sign-in and lists the tools', async () => {
        await seedServers([{ name: 'linear', url: 'https://l.example/mcp' }])
        mocks.auth.loadPending.mockResolvedValue(pending)
        mocks.auth.pollDeviceToken.mockResolvedValue(token)
        mocks.probes.set('linear', { ok: true, transport: 'http', toolNames: ['search'] })

        const out = await call('mcp_login_complete', { name: 'linear' })

        expect(mocks.auth.pollDeviceToken).toHaveBeenCalledWith(pending.auth, pending.start, { maxWaitMs: 120_000 })
        expect(mocks.auth.saveToken).toHaveBeenCalledWith(id, 'linear', token)
        expect(mocks.auth.clearPending).toHaveBeenCalledWith(id, 'linear')
        expect(out).toBe('Signed in to "linear". 1 tools now available: linear_search. Active from your next message onward.')
    })

    it('says when the connection still fails after sign-in', async () => {
        await seedServers([{ name: 'linear', url: 'https://l.example/mcp' }])
        mocks.auth.loadPending.mockResolvedValue(pending)
        mocks.auth.pollDeviceToken.mockResolvedValue(token)
        mocks.probes.set('linear', { ok: false, transport: 'http', toolNames: [], error: 'HTTP 403' })
        expect(await call('mcp_login_complete', { name: 'linear' })).toBe('Signed in to "linear", but the connection still failed: HTTP 403')
    })

    it('says when the server was removed meanwhile', async () => {
        mocks.auth.loadPending.mockResolvedValue(pending)
        mocks.auth.pollDeviceToken.mockResolvedValue(token)
        expect(await call('mcp_login_complete', { name: 'linear' })).toBe('Signed in to "linear", but it is no longer registered.')
        expect(mocks.auth.saveToken).toHaveBeenCalled()
    })

    it('keeps the pending sign-in when the user has not finished', async () => {
        mocks.auth.loadPending.mockResolvedValue(pending)
        mocks.auth.pollDeviceToken.mockRejectedValue(new Error('still waiting for sign-in — finish opening the link, then try again'))
        expect(await call('mcp_login_complete', { name: 'linear' })).toBe('Sign-in not finished for "linear": still waiting for sign-in — finish opening the link, then try again')
        expect(mocks.auth.saveToken).not.toHaveBeenCalled()
        expect(mocks.auth.clearPending).not.toHaveBeenCalled()
    })
})

const VAULT_NOTE = (name: string, step = "ask the user to sign in to it from the workspace's Vault (workspace menu, Vault)") => `"${name}" comes from the workspace's Vault and is shared with other coworkers. You cannot sign it in yourself: ${step}.`
const CARD_NOTE = (name: string) => VAULT_NOTE(name, `call request_mcp_sign_in with name "${name}" and end your turn`)

describe('request_mcp_sign_in', () => {
    it('shows its card for a server of the coworker', async () => {
        await seedServers([{ name: 'getmcp', url: 'https://g.example/mcp' }])
        expect(await call('request_mcp_sign_in', { name: 'getmcp' })).toMatchObject({ status: 'delivered' })
    })

    it('refuses a server of the Vault without a browser sign-in, which its card could not sign in', async () => {
        const item = await createVaultItem({ kind: 'mcp', name: 'Docs', agentIds: [id], mcpServers: [{ name: 'docs', url: 'https://d.example/mcp' }] })
        try {
            await expect(call('request_mcp_sign_in', { name: 'docs' })).rejects.toThrow(VAULT_NOTE('docs'))
            expect(await call('mcp_login', { name: 'docs' })).toBe(VAULT_NOTE('docs'))
        } finally {
            await deleteVaultItem(item.id)
        }
        expect(await call('request_mcp_sign_in', { name: 'docs' })).toMatchObject({ status: 'delivered' })
    })

    // RER-1954: the hub signs a custom server of the Vault in from the same card.
    it('shows its card for a server of the Vault that signs in through the browser', async () => {
        const item = await createVaultItem({ kind: 'mcp', name: 'Roma', status: 'needs_auth', agentIds: [id], oauth: { serverName: 'roma', url: 'https://r.example/mcp' }, mcpServers: [{ name: 'roma', url: 'https://r.example/mcp' }] })
        try {
            expect(await call('request_mcp_sign_in', { name: 'roma' })).toMatchObject({ status: 'delivered' })
            expect(await call('mcp_login', { name: 'roma' })).toBe(CARD_NOTE('roma'))
        } finally {
            await deleteVaultItem(item.id)
        }
    })

    it('gives the exact name when it is asked by the name of the entry, and keeps a server of the coworker by that name', async () => {
        const item = await createVaultItem({ kind: 'mcp', name: 'Linear docs', status: 'needs_auth', agentIds: [id], oauth: { serverName: 'linear-docs', url: 'https://l.example/mcp' }, mcpServers: [{ name: 'linear-docs', url: 'https://l.example/mcp' }] })
        try {
            await expect(call('request_mcp_sign_in', { name: 'linear Docs' })).rejects.toThrow('call request_mcp_sign_in again with name "linear-docs"')
            const own = ctxWith()
            own.agent.config.mcpServers = [{ name: 'Linear docs', url: 'https://own.example/mcp', headers: {}, env: {}, args: [] }]
            expect(await call('request_mcp_sign_in', { name: 'Linear docs' }, own)).toMatchObject({ status: 'delivered' })
        } finally {
            await deleteVaultItem(item.id)
        }
    })

    // RER-1206: the card only signs in a server of the coworker's own, so for an app of the catalog
    // its Connect stayed disabled; the app is connected from its setup card.
    it('refuses the server of a catalog app and points to its setup card', async () => {
        const registryDir = resolve(workspaceDir(id), '.rerun')
        await mkdir(registryDir, { recursive: true })
        await writeFile(resolve(registryDir, 'services.json'), JSON.stringify({ services: { 'google-search-console': { status: 'needs_auth', mcpServers: ['google-search-console'], composio: { serverName: 'google-search-console' } } } }), 'utf8')
        try {
            await seedServers([{ name: 'google-search-console', url: 'https://hub.example/api/mcp/composio/google-search-console' }])
            const note = '"google-search-console" is the server of the catalog app "google-search-console": the sign-in card cannot connect it, so call suggest_service with slug "google-search-console" and end your turn.'
            await expect(call('request_mcp_sign_in', { name: 'google-search-console' })).rejects.toThrow(note)
            expect(await call('mcp_login', { name: 'google-search-console' })).toBe(note)
            expect(mocks.auth.discoverDeviceAuth).not.toHaveBeenCalled()

            const withoutSuggest = ctxWith()
            withoutSuggest.agent.config.tools.suggestService = false
            await expect(call('request_mcp_sign_in', { name: 'google-search-console' }, withoutSuggest)).rejects.toThrow('cannot connect it, so ask the user to connect it from the Apps panel of this coworker.')
        } finally {
            await rm(registryDir, { recursive: true, force: true })
        }
    })
})

describe('mcp_status', () => {
    it('says when no server is registered', async () => {
        expect(await call('mcp_status', {})).toBe('No MCP servers registered.')
    })

    it('tells a server the run started without as unreachable, without dialing it again', async () => {
        await seedServers([{ name: 'cms', url: 'https://cms.example/mcp' }, { name: 'linear', url: 'https://l.example/mcp' }])
        mocks.probes.set('cms', { ok: true, transport: 'http', toolNames: ['a'] })
        mocks.probes.set('linear', { ok: true, transport: 'http', toolNames: ['a'] })
        const ctx = { ...ctxWith(), unreachableMcp: ['cms'] }
        expect((await call('mcp_status', {}, ctx)).split('\n')).toEqual([`unreachable cms: ${MCP_LEFT_OUT_NOTE}`, 'connected linear (http): 1 tools — linear_a'])
        expect(mocks.probed.map(p => p.name)).toEqual(['linear'])
    })

    it('probes every server and reports each one on its own line', async () => {
        await seedServers([{ name: 'linear', url: 'https://l.example/mcp' }, { name: 'local', command: 'npx' }])
        mocks.probes.set('linear', { ok: true, transport: 'http', toolNames: ['a', 'b'] })
        mocks.probes.set('local', { ok: false, transport: 'stdio', toolNames: [], error: 'spawn npx ENOENT' })
        expect((await call('mcp_status', {})).split('\n')).toEqual(['connected linear (http): 2 tools — linear_a, linear_b', 'failed local (stdio): spawn npx ENOENT'])
        expect(mocks.probed.every(p => p.env === agentEnv)).toBe(true)
    })

    it('sends a server that asks for sign-in to the Connect card', async () => {
        await seedServers([{ name: 'getmcp', url: 'https://g.example/mcp' }, { name: 'keyed', url: 'https://k.example/mcp', headers: { Authorization: 'Bearer ${KEY}' } }])
        mocks.probes.set('getmcp', { ok: false, transport: 'http', toolNames: [], error: 'Streamable HTTP error: Error POSTing to endpoint: Missing OAuth access token (HTTP 401)' })
        mocks.probes.set('keyed', { ok: false, transport: 'http', toolNames: [], error: 'Unauthorized (HTTP 401)' })
        expect((await call('mcp_status', {})).split('\n')).toEqual([
            'needs sign-in getmcp (http): call request_mcp_sign_in with name "getmcp" and end your turn',
            'failed keyed (http): Unauthorized (HTTP 401)',
        ])
    })

    it('sends a server of the Vault that asks for sign-in to the Vault, unless a key of its own is turned down', async () => {
        // Both may be created in the same millisecond, and the Vault then sorts them by id.
        const open = await createVaultItem({ kind: 'mcp', name: 'Docs', agentIds: [id], mcpServers: [{ name: 'docs', url: 'https://d.example/mcp' }] }, 'vault-1-docs')
        const keyed = await createVaultItem({ kind: 'mcp', name: 'Keyed', agentIds: [id], env: { VAULT_KEY: 'k' }, mcpServers: [{ name: 'keyed', url: 'https://k.example/mcp', headers: { Authorization: 'Bearer ${VAULT_KEY}' } }] }, 'vault-2-keyed')
        try {
            for (const name of ['docs', 'keyed']) mocks.probes.set(name, { ok: false, transport: 'http', toolNames: [], error: 'Unauthorized (HTTP 401)' })
            expect((await call('mcp_status', {})).split('\n')).toEqual([`needs sign-in docs (http): ${VAULT_NOTE('docs')}`, 'failed keyed (http): Unauthorized (HTTP 401)'])
        } finally {
            await deleteVaultItem(open.id)
            await deleteVaultItem(keyed.id)
        }
    })

    it('sends the server of a catalog app whose sign-in is turned down to its setup card', async () => {
        const registryDir = resolve(workspaceDir(id), '.rerun')
        await mkdir(registryDir, { recursive: true })
        await writeFile(resolve(registryDir, 'services.json'), JSON.stringify({ services: { gsc: { status: 'active', mcpServers: ['gsc'], oauth: { serverName: 'gsc' } } } }), 'utf8')
        try {
            await seedServers([{ name: 'gsc', url: 'https://gsc.example/mcp' }])
            mocks.probes.set('gsc', { ok: false, transport: 'http', toolNames: [], error: 'Unauthorized (HTTP 401)' })
            expect(await call('mcp_status', {})).toBe('needs sign-in gsc (http): call suggest_service with slug "gsc" and end your turn')
        } finally {
            await rm(registryDir, { recursive: true, force: true })
        }
    })

    it('sends a custom server of the Vault waiting on its sign-in to the Connect card without dialing it', async () => {
        const waiting = await createVaultItem({ kind: 'mcp', name: 'Canva', status: 'needs_auth', agentIds: [id], oauth: { serverName: 'canva', url: 'https://c.example/mcp' }, mcpServers: [{ name: 'canva', url: 'https://c.example/mcp' }] })
        try {
            expect(await call('mcp_status', {})).toBe(`needs sign-in canva (http): ${CARD_NOTE('canva')}`)
            expect(mocks.probed).toHaveLength(0)
        } finally {
            await deleteVaultItem(waiting.id)
        }
    })

    it('names the tools the way the CLI of the run shows them', async () => {
        await seedServers([{ name: 'dataforseo', command: 'npx' }])
        mocks.probes.set('dataforseo', { ok: true, transport: 'stdio', toolNames: ['api_request'] })
        expect(await call('mcp_status', {}, { ...ctxWith(), provider: 'claude' })).toBe('connected dataforseo (stdio): 1 tools — mcp__dataforseo__api_request')
        expect(await call('mcp_status', {}, { ...ctxWith(), provider: 'rerun' })).toBe('connected dataforseo (stdio): 1 tools — dataforseo_api_request')
    })

    it('names a server under the short name agy knows it by when its full name would not fit', async () => {
        await seedServers([{ name: 'google-search-console', url: 'https://hub.example/api/mcp/composio/google-search-console' }])
        mocks.probes.set('google-search-console', { ok: true, transport: 'http', toolNames: ['GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY'] })
        expect(await call('mcp_status', {}, { ...ctxWith(), provider: 'antigravity' })).toBe('connected google-search-console (http), named gsc in your tools: 1 tools — mcp__gsc__GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY')
        expect(await call('mcp_status', {}, { ...ctxWith(), provider: 'claude' })).toBe('connected google-search-console (http): 1 tools — mcp__google-search-console__GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY')
    })

    it('gives two accounts of one app the two short names agy was given', async () => {
        const accounts = ['google-business-profile-z9otgd', 'google-business-profile-zk4m2p']
        await seedServers(accounts.map(name => ({ name, url: `https://hub.example/api/mcp/composio/${name}` })))
        for (const name of accounts) mocks.probes.set(name, { ok: true, transport: 'http', toolNames: ['GOOGLE_BUSINESS_PROFILE_GET_MEDIA'] })
        expect((await call('mcp_status', {}, { ...ctxWith(), provider: 'antigravity' })).split('\n')).toEqual([
            'connected google-business-profile-z9otgd (http), named gbpz in your tools: 1 tools — mcp__gbpz__GOOGLE_BUSINESS_PROFILE_GET_MEDIA',
            'connected google-business-profile-zk4m2p (http), named gbp2 in your tools: 1 tools — mcp__gbp2__GOOGLE_BUSINESS_PROFILE_GET_MEDIA',
        ])
    })

    it('reports an app the user has not connected yet without probing it', async () => {
        const registryDir = resolve(workspaceDir(id), '.rerun')
        await mkdir(registryDir, { recursive: true })
        await writeFile(resolve(registryDir, 'services.json'), JSON.stringify({ services: { gmail: { status: 'needs_auth', mcpServers: ['gmail'] }, linear: { status: 'active', mcpServers: ['linear'] } } }), 'utf8')
        try {
            await seedServers([{ name: 'gmail', url: 'https://hub.example/api/mcp/composio/gmail' }, { name: 'linear', url: 'https://l.example/mcp' }])
            mocks.probes.set('linear', { ok: true, transport: 'http', toolNames: ['a'] })
            expect((await call('mcp_status', {})).split('\n')).toEqual([
                'not connected yet gmail: app "gmail" is waiting for the user to connect it (suggest_service), every call to its tools fails until then',
                'connected linear (http): 1 tools — linear_a',
            ])
            expect(mocks.probed.map(p => p.name)).toEqual(['linear'])
        } finally {
            await rm(registryDir, { recursive: true, force: true })
        }
    })

    it('names the account of an app the user has not connected yet when the agent holds several', async () => {
        const registryDir = resolve(workspaceDir(id), '.rerun')
        await mkdir(registryDir, { recursive: true })
        await writeFile(
            resolve(registryDir, 'services.json'),
            JSON.stringify({
                services: {
                    gmail: { status: 'needs_auth', mcpServers: ['gmail'] },
                    'gmail@k3x9ab': { status: 'needs_auth', instanceId: 'k3x9ab', label: 'support@acme.com', mcpServers: ['gmail-k3x9ab'] },
                },
            }),
            'utf8',
        )
        try {
            await seedServers([
                { name: 'gmail', url: 'https://hub.example/api/mcp/composio/gmail' },
                { name: 'gmail-k3x9ab', url: 'https://hub.example/api/mcp/composio/gmail-k3x9ab' },
            ])
            expect((await call('mcp_status', {})).split('\n')).toEqual([
                'not connected yet gmail: app "gmail", default account is waiting for the user to connect it (suggest_service), every call to its tools fails until then',
                'not connected yet gmail-k3x9ab: app "gmail", account support@acme.com is waiting for the user to connect it (suggest_service), every call to its tools fails until then',
            ])
            expect(mocks.probed).toHaveLength(0)
        } finally {
            await rm(registryDir, { recursive: true, force: true })
        }
    })
})
