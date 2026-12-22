import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { AddressInfo } from 'node:net'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-vault-transport-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_HUB_BASE_URL = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const { beforeAll, beforeEach, describe, expect, it, vi } = await import('vitest')
const { rm } = await import('node:fs/promises')
const { createServer: createHttpServer } = await import('node:http')
const { createServer } = await import('../http/server.js')
const { migrate } = await import('../db/migrate.js')
const { vaultDir } = await import('../config/paths.js')
const { forgetVaultCache } = await import('./store.js')
const { agentMcpServers, vaultEnvFor } = await import('./runtime.js')
const { withVaultFolded } = await import('./archive-view.js')
const { prepareMcpServer, probeMcp } = await import('../tools/mcp.js')
const { agentMcpSpawn } = await import('../tools/mcp-pool.js')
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
