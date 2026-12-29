import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-cx-model-routes-'))

const { beforeEach, describe, expect, it } = await import('vitest')
const { mkdir, readFile, rm, writeFile } = await import('node:fs/promises')
const { connectionRoutes } = await import('./connections.js')
const { createServer } = await import('../server.js')
const { agentDir, agentsDir, configPath, connectionsDir } = await import('../../config/paths.js')
const { clearBoxRoutes, readBoxRoutes, readSpaceRoutes } = await import('../../connections/routes.js')

async function put(path: string, body: unknown) {
    return connectionRoutes.request(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
}

async function createClaude(): Promise<{ id: string }> {
    const res = await connectionRoutes.request('/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Claude Clement', provider: 'claude', models: ['opus', 'sonnet'], keys: { CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat-secret' } }) })
    return (await res.json()) as { id: string }
}

async function writeAgent(id: string): Promise<void> {
    await mkdir(agentDir(id), { recursive: true })
    await writeFile(configPath(id), JSON.stringify({ name: id, description: '', connectionId: null, provider: null, model: null, tools: {}, mcpServers: [], selfImprovement: {} }), 'utf8')
}

async function readAgent(id: string): Promise<Record<string, unknown>> {
    return JSON.parse(await readFile(configPath(id), 'utf8')) as Record<string, unknown>
}

beforeEach(async () => {
    await clearBoxRoutes()
    await rm(connectionsDir(), { recursive: true, force: true })
    await rm(agentsDir(), { recursive: true, force: true })
})

describe('Smart routing routes', () => {
    const route = (name: string, pick: { connectionId: string; model: string } | null) => ({ id: name.toLowerCase(), name, description: `asks for ${name}`, examples: [], pick, effort: null, template: null })

    it('keeps a route whose connection went away, and still saves the rest of the list', async () => {
        const created = await createClaude()
        const gone = route('Code', { connectionId: created.id, model: 'opus' })
        expect((await put('/routes', { enabled: true, routes: [gone] })).status).toBe(200)
        expect((await connectionRoutes.request(`/${created.id}`, { method: 'DELETE' })).status).toBe(200)

        expect((await put('/routes', { enabled: false, routes: [gone, route('Summaries', null)] })).status).toBe(200)
        expect(await readBoxRoutes()).toMatchObject({ enabled: false, routes: [{ name: 'Code' }, { name: 'Summaries' }] })
        expect((await put('/routes', { enabled: false, routes: [gone, route('Quick', { connectionId: 'nope', model: 'opus' })] })).status).toBe(404)
        expect((await put('/routes', { enabled: false, routes: [gone, route('Quick', { connectionId: created.id, model: 'sonnet' })] })).status).toBe(404)
    })

    it("lets a coworker keep the picks it copied from the workspace, and checks the new ones", async () => {
        const created = await createClaude()
        const copied = route('Code', { connectionId: created.id, model: 'opus' })
        await put('/routes', { enabled: true, routes: [copied] })
        await writeAgent('star')
        const app = createServer()
        const patchAgent = (routes: unknown) => app.request('/agents/star', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ routes }) })
        expect((await connectionRoutes.request(`/${created.id}`, { method: 'DELETE' })).status).toBe(200)

        expect((await patchAgent([copied])).status).toBe(200)
        expect((await patchAgent([copied, route('Summaries', null)])).status).toBe(200)
        expect((await patchAgent([copied, route('Quick', { connectionId: 'nope', model: 'opus' })])).status).toBe(404)
        expect((await readAgent('star')).routes).toMatchObject([{ name: 'Code' }, { name: 'Summaries' }])
    })

    it("saves the routes of one Box beside the others, lists them, and sends a Box back to the workspace's", async () => {
        const created = await createClaude()
        const copied = route('Code', { connectionId: created.id, model: 'opus' })
        await put('/routes', { enabled: true, routes: [copied] })
        expect((await connectionRoutes.request(`/${created.id}`, { method: 'DELETE' })).status).toBe(200)

        expect((await put('/space-routes/marketing', { routes: [copied, route('Summaries', null)] })).status).toBe(200)
        expect((await put('/space-routes/sales', { routes: [route('Quick', null)] })).status).toBe(200)
        expect((await put('/space-routes/sales', { routes: [route('Quick', { connectionId: 'nope', model: 'opus' })] })).status).toBe(404)
        const listed = (await (await connectionRoutes.request('/')).json()) as { spaceRoutes: Record<string, Array<{ name: string }>> }
        expect(Object.keys(listed.spaceRoutes).sort()).toEqual(['marketing', 'sales'])

        expect((await put('/space-routes/marketing', { routes: null })).status).toBe(200)
        expect(await readSpaceRoutes()).toMatchObject({ sales: [{ name: 'Quick' }] })
        expect((await readSpaceRoutes()).marketing).toBeUndefined()
        await put('/space-routes/sales', { routes: null })
    })

    it('keeps the routes of two Boxes written at the same time', async () => {
        const [marketing, sales] = await Promise.all([put('/space-routes/marketing', { routes: [route('Copy', null)] }), put('/space-routes/sales', { routes: [route('Quick', null)] })])
        expect([marketing.status, sales.status]).toEqual([200, 200])
        expect(Object.keys(await readSpaceRoutes()).sort()).toEqual(['marketing', 'sales'])
        await Promise.all([put('/space-routes/marketing', { routes: null }), put('/space-routes/sales', { routes: null })])
        expect(await readSpaceRoutes()).toEqual({})
    })
})
