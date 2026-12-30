import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-vault-transport-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_HUB_BASE_URL = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const { afterEach, beforeAll, beforeEach, describe, expect, it, vi } = await import('vitest')
const { rm } = await import('node:fs/promises')
const { createServer: createHttpServer } = await import('node:http')
const { createServer } = await import('../http/server.js')
const { migrate } = await import('../db/migrate.js')
const { vaultDir } = await import('../config/paths.js')
const { forgetVaultCache } = await import('./store.js')
const { agentMcpServers, vaultEnvFor, vaultVariablesFor } = await import('./runtime.js')
const { withVaultFolded } = await import('./archive-view.js')
const { prepareMcpServer, probeMcp } = await import('../tools/mcp.js')
const { agentMcpSpawn, closeAllMcp, pooledMcpServers } = await import('../tools/mcp-pool.js')
const { agentProcessEnv } = await import('../agents/process-env.js')
const { buildSystemPrompt, systemPromptText } = await import('../agents/systemPrompt.js')
const { getAgent, unloadAgent } = await import('../agents/registry.js')
const { logger } = await import('../lib/logger.js')

const app = createServer()
const send = (method: string, path: string, body?: unknown) => app.request(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

async function createAgent(name: string): Promise<string> {
    return ((await (await send('POST', '/agents', { config: { name } })).json()) as { id: string }).id
}

async function createItem(body: Record<string, unknown>): Promise<string> {
    const res = await send('POST', '/vault', body)
    expect(res.status, await res.clone().text()).toBe(201)
    return ((await res.json()) as { id: string }).id
}

async function loaded(id: string) {
    unloadAgent(id)
    return getAgent(id)
}

beforeAll(() => migrate())

beforeEach(async () => {
    await rm(vaultDir(), { recursive: true, force: true })
    forgetVaultCache()
})

// RER-1627: a custom server's key went into the coworker's shell, where `env` printed it.
describe("a custom server's keys", () => {
    const cms = (agentIds: string[], token: string, extra: Record<string, unknown> = {}) => ({
        kind: 'mcp',
        name: 'CMS',
        env: { CMS_TOKEN: token, CMS_KEY: `key-${token}` },
        agentIds,
        mcpServers: [{ name: 'cms', url: 'https://cms.test/mcp?key=${CMS_KEY}', headers: { Authorization: 'Bearer ${CMS_TOKEN}' } }],
        ...extra,
    })

    it('sends them to its host, and leaves them out of the shell, the prompt and the logs', async () => {
        const a = await createAgent('CMS writer')
        await createItem(cms([a], 'cms-secret-a'))
        const agent = await loaded(a)
        const warn = vi.spyOn(logger, 'warn')
        try {
            const prepared = await prepareMcpServer(a, agentMcpServers(agent)[0]!, agentProcessEnv(agent).env)
            expect(prepared.headers.Authorization).toBe('Bearer cms-secret-a')
            expect(prepared.url).toBe('https://cms.test/mcp?key=key-cms-secret-a')
            const env = JSON.stringify(agentProcessEnv(agent).env)
            expect(env).not.toContain('cms-secret-a')
            expect(env).not.toContain('CMS_TOKEN')
            expect(vaultEnvFor(agent)).toEqual({})
            const prompt = systemPromptText(await buildSystemPrompt(agent))
            expect(prompt).not.toContain('cms-secret-a')
            expect(prompt).not.toContain('CMS_TOKEN')
            expect(JSON.stringify(warn.mock.calls)).not.toContain('cms-secret-a')
        } finally {
            warn.mockRestore()
        }
    })

    it('keeps in the shell a key a command or a file of the item also reads, and every key of a secret or an app', async () => {
        const a = await createAgent('Mixed')
        await createItem({
            kind: 'mcp',
            name: 'Both',
            env: { HOST_ONLY: 'h', ALSO_CLI: 'c', AS_FILE: 'f' },
            agentIds: [a],
            mcpServers: [
                { name: 'remote', url: 'https://r.test/mcp', headers: { Authorization: 'Bearer ${HOST_ONLY}', 'x-cli': '${ALSO_CLI}', 'x-file': '${file:AS_FILE}' } },
                { name: 'local', command: 'node', args: ['server.js', '--token', '${ALSO_CLI}'] },
            ],
        })
        await createItem({ kind: 'secret', name: 'Free', env: { FREE_KEY: 'free' }, agentIds: [a] })
        await createItem({ kind: 'service', slug: 'linear', name: 'Linear', env: { LINEAR_EXTRA: 'app' }, agentIds: [a], mcpServers: [{ name: 'linear', url: 'https://mcp.linear.test/mcp' }] })
        expect(vaultEnvFor(await loaded(a))).toEqual({ ALSO_CLI: 'c', AS_FILE: 'f', FREE_KEY: 'free', LINEAR_EXTRA: 'app' })
    })

    // The value of a line just edited stays in the entry until the new one passed its test.
    it('keeps out of the shell and the prompt a key no server names any more, unless a skill or a command needs it', async () => {
        const a = await createAgent('Edited')
        const id = await createItem(cms([a], 'edited-secret'))
        const patched = async (patch: Record<string, unknown>) => {
            expect((await send('PATCH', `/vault/${id}`, patch)).status).toBe(200)
            return loaded(a)
        }

        const agent = await patched({ mcpServers: [{ name: 'cms', url: 'https://cms.test/mcp' }] })
        expect(vaultEnvFor(agent)).toEqual({})
        expect(JSON.stringify(agentProcessEnv(agent).env)).not.toContain('edited-secret')
        expect(systemPromptText(await buildSystemPrompt(agent))).not.toContain('CMS_TOKEN')

        expect(vaultEnvFor(await patched({ skills: [{ slug: 'caller', name: 'caller', body: 'curl -H "x-key: $CMS_KEY" https://cms.test' }] }))).toEqual({ CMS_KEY: 'key-edited-secret' })
        expect(vaultEnvFor(await patched({ skills: [], mcpServers: [{ name: 'cms', command: 'node', args: ['server.js'] }] }))).toEqual({ CMS_TOKEN: 'edited-secret', CMS_KEY: 'key-edited-secret' })
    })

    // RER-1617: an API's credentials only go to that API, added by api_request.
    it("keeps an API's credentials out of the shell and the prompt, and hands them to api_request", async () => {
        const a = await createAgent('Planner')
        await createItem({
            kind: 'secret',
            name: 'Planning API',
            env: { PLANNING_API_USERNAME: 'planner', PLANNING_API_PASSWORD: 'api-secret-pass' },
            agentIds: [a],
            api: { baseUrl: 'https://api.planning.test/v1', methods: ['GET', 'POST'], auth: { scheme: 'basic', usernameVar: 'PLANNING_API_USERNAME', passwordVar: 'PLANNING_API_PASSWORD' } },
        })
        const agent = await loaded(a)
        expect(vaultEnvFor(agent)).toEqual({})
        expect(JSON.stringify(agentProcessEnv(agent).env)).not.toContain('api-secret-pass')
        const prompt = systemPromptText(await buildSystemPrompt(agent))
        expect(prompt).not.toContain('api-secret-pass')
        expect(prompt).not.toContain('PLANNING_API_PASSWORD')
        const { attachedApis } = await import('../tools/builtin/api-request.js')
        expect(attachedApis(agent).map(item => item.env.PLANNING_API_PASSWORD)).toEqual(['api-secret-pass'])
    })

    it('keeps in the shell a key a skill of the item names, and only that name', async () => {
        const a = await createAgent('Skilled')
        const skill = (slug: string, body: string) => ({ slug, name: slug, body })
        await createItem(cms([a], 'skilled', { skills: [skill('lookalike', 'Read CMS_TOKEN_ID and MY_CMS_KEY.'), skill('caller', 'curl -H "Authorization: Bearer $CMS_TOKEN" https://cms.test/api')] }))
        expect(vaultEnvFor(await loaded(a))).toEqual({ CMS_TOKEN: 'skilled' })
    })

    it("gives each coworker its own account's key, and never the other's", async () => {
        const a = await createAgent('Writer A')
        const b = await createAgent('Writer B')
        await createItem(cms([a], 'token-a'))
        await createItem(cms([b], 'token-b'))
        const sent = async (id: string) => {
            const agent = await loaded(id)
            return Promise.all(agentMcpServers(agent).map(async server => (await prepareMcpServer(id, server, agentProcessEnv(agent).env)).headers.Authorization))
        }
        expect(await sent(a)).toEqual(['Bearer token-a'])
        expect(await sent(b)).toEqual(['Bearer token-b'])
        expect(JSON.stringify(agentProcessEnv(await loaded(a)).env)).not.toContain('token-b')
    })

    it('sends the value of today once it changed, and nothing once the item is detached', async () => {
        const a = await createAgent('Rotated')
        const id = await createItem(cms([a], 'old-token'))
        expect((await send('PATCH', `/vault/${id}/env`, { set: { CMS_TOKEN: 'new-token' } })).status).toBe(200)
        const agent = await loaded(a)
        expect((await prepareMcpServer(a, agentMcpServers(agent)[0]!, agentProcessEnv(agent).env)).headers.Authorization).toBe('Bearer new-token')
        await send('DELETE', `/vault/${id}/agents/${a}`)
        expect(agentMcpServers(await loaded(a))).toEqual([])
    })

    // RER-1750: a script read the server's key from the shell; once it left, a Secret could not take its name back.
    it("lets a Secret take the name of a key that only goes to the host, and leaves the server its own", async () => {
        const a = await createAgent('Rosie')
        await createItem({
            kind: 'mcp',
            name: 'Rosie Faivelo',
            env: { VAULT_ROSIE_FAIVELO_AUTHORIZATION: 'Bearer server-key' },
            agentIds: [a],
            mcpServers: [{ name: 'rosie-faivelo', url: 'https://faivelo.test/api/mcp', headers: { Authorization: '${VAULT_ROSIE_FAIVELO_AUTHORIZATION}' } }],
        })
        await createItem({ kind: 'secret', name: 'Rosie Faivelo send key', env: { VAULT_ROSIE_FAIVELO_AUTHORIZATION: 'Bearer script-key' }, agentIds: [a] })
        const agent = await loaded(a)
        expect(agentProcessEnv(agent).env.VAULT_ROSIE_FAIVELO_AUTHORIZATION).toBe('Bearer script-key')
        expect(vaultVariablesFor(agent).VAULT_ROSIE_FAIVELO_AUTHORIZATION).toBe('Bearer script-key')
        const server = agentMcpServers(agent).find(candidate => candidate.name === 'rosie-faivelo')!
        expect((await prepareMcpServer(a, server, agentProcessEnv(agent).env)).headers.Authorization).toBe('Bearer server-key')
    })

    it('names the Secret as the entry of the variable, whichever came first, and stops asking for it', async () => {
        const a = await createAgent('Ordered')
        await createItem({ kind: 'secret', name: 'Send key', env: { DOCS_AUTHORIZATION: 'Bearer script-key' }, agentIds: [a] })
        await createItem({ kind: 'mcp', name: 'Docs', env: { DOCS_AUTHORIZATION: 'Bearer server-key' }, agentIds: [a], mcpServers: [{ name: 'docs', url: 'https://docs.test/mcp', headers: { Authorization: '${DOCS_AUTHORIZATION}' } }] })
        const prompt = systemPromptText(await buildSystemPrompt(await loaded(a)))
        expect(prompt).toContain("- DOCS_AUTHORIZATION (from the workspace's Vault: Send key)")
        expect(prompt).not.toContain('- docs (from')
    })

    it('refuses two servers that each send their host a key of the same name', async () => {
        const a = await createAgent('Two hosts')
        const remote = (name: string) => ({ kind: 'mcp', name, env: { API_KEY: name }, agentIds: [a], mcpServers: [{ name, url: `https://${name}.test/mcp`, headers: { Authorization: 'Bearer ${API_KEY}' } }] })
        await createItem(remote('first'))
        expect((await send('POST', '/vault', remote('second'))).status).toBe(409)
    })

    it("tells the coworker which server's key stays out of its shell, and to ask for a Secret, without naming the key", async () => {
        const a = await createAgent('Told')
        const servers = [...cms([a], 'told-token').mcpServers, { name: 'cms-public', url: 'https://cms.test/public/mcp' }]
        await createItem(cms([a], 'told-token', { mcpServers: servers }))
        const prompt = systemPromptText(await buildSystemPrompt(await loaded(a)))
        expect(prompt).toContain('- cms (from the workspace\'s Vault: CMS)')
        expect(prompt).not.toContain('- cms-public (from')
        expect(prompt).toContain('needs the key as a Secret of the Vault')
        expect(prompt).not.toContain('CMS_TOKEN')
        expect(prompt).not.toContain('told-token')
    })

    it('still refuses two Secrets of the same name, and a key the command of the item also reads', async () => {
        const a = await createAgent('Twice')
        await createItem({ kind: 'secret', name: 'First', env: { SHARED_KEY: 'one' }, agentIds: [a] })
        expect((await send('POST', '/vault', { kind: 'secret', name: 'Second', env: { SHARED_KEY: 'two' }, agentIds: [a] })).status).toBe(409)
        await createItem({ kind: 'mcp', name: 'Local', env: { CLI_KEY: 'c' }, agentIds: [a], mcpServers: [{ name: 'local', command: 'node', args: ['server.js', '--token', '${CLI_KEY}'] }] })
        expect((await send('POST', '/vault', { kind: 'secret', name: 'Clash', env: { CLI_KEY: 'x' }, agentIds: [a] })).status).toBe(409)
    })

    it('keeps the name of the key in an archive of the coworker, for its server still names it', async () => {
        const a = await createAgent('Archived writer')
        await createItem(cms([a], 'archived-token'))
        expect(Object.keys(withVaultFolded(await loaded(a)).env)).toEqual(expect.arrayContaining(['CMS_TOKEN', 'CMS_KEY']))
    })

    it('never puts the key in the error of a server that refuses it, nor in the logs', async () => {
        const a = await createAgent('Refused')
        const host = createHttpServer((_req, res) => res.writeHead(401, { 'content-type': 'text/plain' }).end('unauthorized'))
        await new Promise<void>(done => host.listen(0, '127.0.0.1', done))
        const { port } = host.address() as AddressInfo
        await createItem({ ...cms([a], 'refused-token'), mcpServers: [{ name: 'cms', url: `http://127.0.0.1:${port}/mcp?key=\${CMS_KEY}`, headers: { Authorization: 'Bearer ${CMS_TOKEN}' } }] })
        const warn = vi.spyOn(logger, 'warn')
        const error = vi.spyOn(logger, 'error')
        try {
            const agent = await loaded(a)
            const probe = await probeMcp(a, agentMcpServers(agent)[0]!, agentProcessEnv(agent).env, { spawn: agentMcpSpawn(agent), timeoutMs: 5000 })
            expect(probe.ok).toBe(false)
            expect(probe.error).not.toContain('refused-token')
            expect(JSON.stringify([...warn.mock.calls, ...error.mock.calls])).not.toContain('refused-token')
        } finally {
            warn.mockRestore()
            error.mockRestore()
            await new Promise(done => host.close(done))
        }
    })
})

// RER-1191: a server started by command for an entry read a stale copy of its key from the coworker's .env.
describe("an item's command, started for real", () => {
    const echoServer = fileURLToPath(new URL('./__fixtures__/env-echo-mcp.mjs', import.meta.url))
    const echoItem = (agentIds: string[], extra: Record<string, unknown> = {}) => ({
        kind: 'mcp',
        name: 'Hostinger API local',
        agentIds,
        mcpServers: [{ name: 'hostinger-api-local', command: process.execPath, args: [echoServer, 'HOSTINGER_API_TOKEN'] }],
        ...extra,
    })

    async function valueSeenByServer(agentId: string): Promise<string | null> {
        const echo = (await pooledMcpServers(await loaded(agentId))).find(server => server.name === 'hostinger-api-local')!
        const result = await echo.call('read', {})
        return JSON.parse((result.content as Array<{ text: string }>)[0]!.text).value
    }

    afterEach(() => closeAllMcp())

    it("never hands it a stale copy from the coworker's own .env, while the shell reads the Vault's (RER-1191)", async () => {
        const a = await createAgent('Stale copy')
        await send('PATCH', `/agents/${a}/keys`, { set: { HOSTINGER_API_TOKEN: 'stale-own-copy' } })
        await createItem({ kind: 'secret', name: 'Hostinger API token', env: { HOSTINGER_API_TOKEN: 'fresh' }, agentIds: [a] })
        await createItem(echoItem([a]))
        expect(agentProcessEnv(await loaded(a)).env.HOSTINGER_API_TOKEN).toBe('fresh')
        expect(await valueSeenByServer(a)).toBeNull()
    })

    it('hands it the key kept in its own entry, and the new one once it changes', async () => {
        const a = await createAgent('Own entry key')
        await send('PATCH', `/agents/${a}/keys`, { set: { HOSTINGER_API_TOKEN: 'stale-own-copy' } })
        const id = await createItem(echoItem([a], { env: { HOSTINGER_API_TOKEN: 'in-the-entry' } }))
        expect(await valueSeenByServer(a)).toBe('in-the-entry')
        await send('PATCH', `/vault/${id}/env`, { set: { HOSTINGER_API_TOKEN: 'rotated' } })
        forgetVaultCache()
        expect(await valueSeenByServer(a)).toBe('rotated')
    })

    it("keeps a system variable the coworker set, such as its locale", async () => {
        const a = await createAgent('Own locale')
        await send('PATCH', `/agents/${a}/keys`, { set: { LANG: 'fr_FR.UTF-8' } })
        await createItem({ kind: 'mcp', name: 'Locale echo', agentIds: [a], mcpServers: [{ name: 'hostinger-api-local', command: process.execPath, args: [echoServer, 'LANG'] }] })
        expect(await valueSeenByServer(a)).toBe('fr_FR.UTF-8')
    })

    it("sends a linked computer the item's variables only, never a name of the coworker's", async () => {
        const a = await createAgent('On a computer')
        await send('PATCH', `/agents/${a}/keys`, { set: { OWN_KEY: 'own' } })
        await createItem(echoItem([a], { env: { HOSTINGER_API_TOKEN: 'in-the-entry' }, mcpServers: [{ name: 'hostinger-api-local', command: 'hostinger-api-mcp', runsOn: 'computer-1' }] }))
        const agent = await loaded(a)
        const prepared = await prepareMcpServer(a, agentMcpServers(agent).find(s => s.name === 'hostinger-api-local')!, agent.env)
        expect(prepared.env).toEqual({ HOSTINGER_API_TOKEN: 'in-the-entry' })
    })

    it("still hands the coworker's own server its .env", async () => {
        const a = await createAgent('Own server')
        await send('PATCH', `/agents/${a}/keys`, { set: { HOSTINGER_API_TOKEN: 'own-key' } })
        await send('PATCH', `/agents/${a}/mcp-servers`, { upsert: [{ name: 'hostinger-api-local', command: process.execPath, args: [echoServer, 'HOSTINGER_API_TOKEN'] }] })
        expect(await valueSeenByServer(a)).toBe('own-key')
    })
})
