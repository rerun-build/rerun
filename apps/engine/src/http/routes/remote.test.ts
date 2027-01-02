import { mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-remote-routes-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_HUB_BASE_URL = ''
process.env.RERUN_REMOTE_COMPUTERS = 'on'

const { beforeEach, describe, expect, it, vi } = await import('vitest')
const { mkdir, readFile, rm, stat, writeFile } = await import('node:fs/promises')
const { createServer } = await import('../server.js')
const { remoteComputersPath, remoteDir } = await import('../../config/paths.js')
const { readComputers } = await import('../../remote/store.js')
const { WebSocketServer } = await import('ws')
const { acceptComputer } = await import('../../remote/socket.js')
const { forgetComputer, liveConnection } = await import('../../remote/registry.js')
const { connectFakeComputer } = await import('../../remote/__fixtures__/fake-computer.js')

const app = createServer()

function send(method: string, path: string, body?: unknown) {
    return app.request(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
}

beforeEach(async () => {
    await rm(remoteDir(), { recursive: true, force: true })
})

describe('/remote/computers', () => {
    it('lists nothing on a box no computer was linked to', async () => {
        const res = await send('GET', '/remote/computers')
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ computers: [] })
    })

    it('registers a computer the hub linked, offline until it connects, in a file only the engine reads', async () => {
        const res = await send('PUT', '/remote/computers/c1', { handle: 'studio-pc', name: 'Studio PC' })
        expect(res.status).toBe(200)
        expect(await res.json()).toMatchObject({ id: 'c1', handle: 'studio-pc', name: 'Studio PC', online: false, paused: false, lastSeenAt: null, facts: null, capabilities: [], settings: { mode: 'remember', unattended: true } })
        expect((await stat(remoteComputersPath())).mode & 0o777).toBe(0o600)
        expect((await stat(remoteDir())).mode & 0o777).toBe(0o700)
    })

    it('renames a computer and changes only the settings it is sent', async () => {
        await send('PUT', '/remote/computers/c1', { handle: 'studio-pc', name: 'Studio PC', settings: { mode: 'ask', allowedPrograms: ['ffmpeg'] } })
        const res = await send('PUT', '/remote/computers/c1', { handle: 'studio-pc', name: 'Edit suite', settings: { unattended: false } })
        expect(await res.json()).toMatchObject({ name: 'Edit suite', handle: 'studio-pc', settings: { mode: 'ask', unattended: false, allowedPrograms: ['ffmpeg'] } })
        expect(await readComputers()).toHaveLength(1)
    })

    it('reads a file of an engine that had no mode per coworker, and keeps its settings when one is added', async () => {
        await mkdir(remoteDir(), { recursive: true })
        const previous = { id: 'c1', handle: 'studio-pc', name: 'Studio PC', settings: { mode: 'ask', unattended: false, allowedPrograms: ['ffmpeg'], allowedFolders: ['/Volumes/Rushes'], screenAlways: true } }
        await writeFile(remoteComputersPath(), JSON.stringify({ computers: [previous] }))
        expect((await readComputers())[0]?.settings).toEqual({ ...previous.settings, screenGrants: [], coworkers: [], askAlways: [], mcpLaunches: [] })
        const coworkers = [{ agentId: 'foreman', mode: 'full', expiresAt: '2026-12-22T10:00:00.000Z' }]
        const res = await send('PUT', '/remote/computers/c1', { handle: 'studio-pc', name: 'Studio PC', settings: { coworkers, askAlways: ['git'] } })
        expect((await res.json()).settings).toEqual({ ...previous.settings, screenGrants: [], coworkers, askAlways: ['git'], mcpLaunches: [] })
        expect(JSON.parse(await readFile(remoteComputersPath(), 'utf8')).computers[0].settings).toEqual({ ...previous.settings, screenGrants: [], coworkers, askAlways: ['git'], mcpLaunches: [] })
    })

    it('refuses a coworker mode out of shape', async () => {
        expect((await send('PUT', '/remote/computers/c1', { handle: 'studio-pc', name: 'S', settings: { coworkers: [{ agentId: 'a', mode: 'yolo', expiresAt: null }] } })).status).toBe(400)
        expect((await send('PUT', '/remote/computers/c1', { handle: 'studio-pc', name: 'S', settings: { coworkers: [{ agentId: 'a', mode: 'full', expiresAt: 'tomorrow' }] } })).status).toBe(400)
    })

    it('refuses a handle that could not be written as #handle, and settings out of shape', async () => {
        expect((await send('PUT', '/remote/computers/c1', { handle: 'Studio PC', name: 'Studio PC' })).status).toBe(400)
        expect((await send('PUT', '/remote/computers/c1', { handle: 'studio-pc', name: '' })).status).toBe(400)
        expect((await send('PUT', '/remote/computers/c1', { handle: 'studio-pc', name: 'S', settings: { mode: 'yolo' } })).status).toBe(400)
        expect(await readComputers()).toEqual([])
    })

    it('keeps an "always allow" once, for the computer it names', async () => {
        await send('PUT', '/remote/computers/c1', { handle: 'studio-pc', name: 'Studio PC' })
        await send('POST', '/remote/computers/c1/rules', { kind: 'program', program: 'ffmpeg' })
        await send('POST', '/remote/computers/c1/rules', { kind: 'program', program: 'ffmpeg' })
        await send('POST', '/remote/computers/c1/rules', { kind: 'folder', folder: '/Volumes/Rushes' })
        const res = await send('POST', '/remote/computers/c1/rules', { kind: 'screen' })
        expect((await res.json()).settings).toMatchObject({ allowedPrograms: ['ffmpeg'], allowedFolders: ['/Volumes/Rushes'], screenAlways: true })
        expect((await send('POST', '/remote/computers/c9/rules', { kind: 'screen' })).status).toBe(404)
        expect((await send('POST', '/remote/computers/c1/rules', { kind: 'program', program: '' })).status).toBe(400)
    })

    // RER-1098, RER-1540: an app kept for a coworker replaces what was kept before of the same app,
    // whatever the window title, and the ones whose time ran out go; one is removed by its id, leaving
    // the others, and never by the settings.
    it('keeps an app for a coworker, once per app, and lets it be removed', async () => {
        await send('PUT', '/remote/computers/c1', { handle: 'studio-pc', name: 'Studio PC' })
        const window = { kind: 'window', agentId: 'a1', agentName: 'Julia', app: 'Conductor', title: 'release' }
        const past = new Date(Date.now() - 1000).toISOString()
        await send('POST', '/remote/computers/c1/rules', { ...window, title: 'old', until: past })
        await send('POST', '/remote/computers/c1/rules', { ...window, title: 'other tab', until: null })
        const tonight = new Date(Date.now() + 3_600_000).toISOString()
        const res = await send('POST', '/remote/computers/c1/rules', { ...window, until: tonight })
        const { screenGrants } = (await res.json()).settings
        expect(screenGrants).toMatchObject([{ agentId: 'a1', agentName: 'Julia', app: 'Conductor', title: '', until: tonight }])
        expect(typeof screenGrants[0].id).toBe('string')
        expect((await send('POST', '/remote/computers/c1/rules', { ...window, until: 'tonight' })).status).toBe(400)
        const notes = await send('POST', '/remote/computers/c1/rules', { ...window, app: 'Notes', title: 'Ideas', until: null })
        expect((await notes.json()).settings.screenGrants).toHaveLength(2)
        await send('PUT', '/remote/computers/c1', { handle: 'studio-pc', name: 'Studio PC', settings: { unattended: false, screenGrants: [] } })
        const removed = await send('DELETE', `/remote/computers/c1/screen-grants/${screenGrants[0].id}`)
        expect((await removed.json()).settings.screenGrants).toMatchObject([{ app: 'Notes', title: '' }])
        expect((await send('DELETE', `/remote/computers/c9/screen-grants/${screenGrants[0].id}`)).status).toBe(404)
    })

    // RER-1388: the yes to one exact launch of an MCP server, kept on the computer without a secret,
    // once per launch, and removed by its id.
    it('keeps the launch of an MCP server, once per launch, and lets it be removed', async () => {
        await send('PUT', '/remote/computers/c1', { handle: 'studio-pc', name: 'Studio PC' })
        const launch = { kind: 'mcp', server: 'proton-diag', executable: '/opt/homebrew/bin/python3', args: ['diagnose.py', '--port', '1143'], env: [{ name: 'BRIDGE_PASSWORD', fromVault: true }, { name: 'BRIDGE_HOST', fromVault: false, value: '127.0.0.1' }] }
        await send('POST', '/remote/computers/c1/rules', launch)
        await send('POST', '/remote/computers/c1/rules', { ...launch, server: 'proton' })
        const res = await send('POST', '/remote/computers/c1/rules', { ...launch, args: ['other.py'] })
        const { mcpLaunches } = (await res.json()).settings
        expect(mcpLaunches).toMatchObject([
            { server: 'proton', args: ['diagnose.py', '--port', '1143'] },
            { server: 'proton-diag', args: ['other.py'] },
        ])
        expect(mcpLaunches[0].env).toEqual(launch.env)
        expect((await send('POST', '/remote/computers/c1/rules', { ...launch, env: [{ name: 'BRIDGE_PASSWORD', fromVault: false }] })).status).toBe(400)
        await send('PUT', '/remote/computers/c1', { handle: 'studio-pc', name: 'Studio PC', settings: { mode: 'ask', mcpLaunches: [] } })
        const removed = await send('DELETE', `/remote/computers/c1/mcp-launches/${mcpLaunches[0].id}`)
        expect((await removed.json()).settings.mcpLaunches).toMatchObject([{ args: ['other.py'] }])
        expect((await send('DELETE', `/remote/computers/c9/mcp-launches/${mcpLaunches[0].id}`)).status).toBe(404)
    })

    it('forgets an unlinked computer, and says so for one it never knew', async () => {
        await send('PUT', '/remote/computers/c1', { handle: 'studio-pc', name: 'Studio PC' })
        await send('PUT', '/remote/computers/c2', { handle: 'laptop', name: 'Laptop' })
        expect((await send('DELETE', '/remote/computers/c1')).status).toBe(200)
        expect((await readComputers()).map(c => c.id)).toEqual(['c2'])
        expect((await send('DELETE', '/remote/computers/c1')).status).toBe(404)
    })

    it('reads past an entry it cannot read, and a file that is not JSON as empty', async () => {
        await mkdir(remoteDir(), { recursive: true })
        await writeFile(remoteComputersPath(), JSON.stringify({ computers: [{ id: 'c1', handle: 'ok', name: 'Ok', capabilities: ['shell', 'teleport'], facts: { bogus: true } }, { id: 'c2' }] }), 'utf8')
        const [only, ...rest] = await readComputers()
        expect(rest).toEqual([])
        expect(only).toMatchObject({ id: 'c1', capabilities: ['shell'], facts: null })
        await writeFile(remoteComputersPath(), '{', 'utf8')
        expect(await readComputers()).toEqual([])
        await writeFile(remoteComputersPath(), '{"computers":{}}', 'utf8')
        expect(await readComputers()).toEqual([])
    })

    it('fails loudly on a file it cannot open, rather than reading it as empty', async () => {
        await mkdir(remoteComputersPath(), { recursive: true })
        expect((await send('GET', '/remote/computers')).status).toBe(500)
        expect(await readFile(remoteComputersPath()).catch(err => err.code)).toBe('EISDIR')
    })
})

// RER-2121: the hub says an order waits; the computer reads it there, and nothing of it comes this way.
describe('/remote/computers/:id/admin/sync', () => {
    it('passes on that there is something to read, and says what the computer did', async () => {
        const studio = { id: 'c1', handle: 'studio-pc', name: 'Studio PC' }
        await send('PUT', '/remote/computers/c1', { handle: studio.handle, name: studio.name })
        expect((await send('POST', '/remote/computers/c1/admin/sync')).ok).toBe(false)
        const wss = new WebSocketServer({ port: 0 })
        wss.on('connection', ws => acceptComputer(ws, studio))
        await new Promise(done => wss.once('listening', done))
        const computer = await connectFakeComputer(`ws://127.0.0.1:${(wss.address() as AddressInfo).port}`, { handlers: { 'admin.sync': () => ({ on: true }) } })
        try {
            await computer.welcome
            await vi.waitFor(() => expect(liveConnection('c1')).not.toBeNull())
            const res = await send('POST', '/remote/computers/c1/admin/sync', { on: true, until: null })
            expect([res.status, await res.json()]).toEqual([200, { on: true }])
            expect(computer.requests).toEqual([{ method: 'admin.sync', params: {} }])
        } finally {
            await computer.close()
            await forgetComputer('c1')
            await new Promise(done => wss.close(done))
        }
    })
})

describe('/remote/computers on a box where computers are off', () => {
    it('answers nothing', async () => {
        vi.resetModules()
        vi.stubEnv('RERUN_REMOTE_COMPUTERS', 'off')
        const { createServer: create } = await import('../server.js')
        const res = await create().request('/remote/computers')
        expect(res.status).toBe(404)
        vi.unstubAllEnvs()
    })
})
