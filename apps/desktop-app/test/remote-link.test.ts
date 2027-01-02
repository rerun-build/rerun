import { mkdtempSync, realpathSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WebSocketServer, type WebSocket } from 'ws'
import { REMOTE_CLOSE, REMOTE_PROTOCOL_MAX, type RemoteCapability } from '@rerun/contracts'
import type { AdminCheck, LentAdmin, WorkerLinkState, WorkerToMain } from '../src/shared/remote-worker'
import { ComputerWorker, type ComputerWorkerOptions } from '../src/worker/computer-worker'
import { fakeSudo } from './fake-sudo'

// A hub that answers the connect route as told, and an engine that welcomes the computer and records
// what it says, both on real sockets.

type HubAnswer = { status: number; body?: unknown; retryAfter?: string }

let hub: Server
let engine: WebSocketServer
let hubAnswer: () => HubAnswer
let hubCalls: { authorization: string | undefined; body: unknown }[]
let sockets: WebSocket[]
let hellos: Record<string, unknown>[]
let frames: Record<string, unknown>[]
let enginePort: number
let hubOrigin: string
let messages: WorkerToMain[]
let workers: ComputerWorker[]
let welcomeProtocol: number
const dataDir = mkdtempSync(join(tmpdir(), 'rerun-worker-'))
const workDir = join(dataDir, 'Rerun')

beforeEach(async () => {
    hubCalls = []
    sockets = []
    hellos = []
    frames = []
    messages = []
    workers = []
    welcomeProtocol = 1
    engine = new WebSocketServer({ port: 0 })
    engine.on('connection', ws => {
        sockets.push(ws)
        ws.once('message', data => {
            const hello = JSON.parse(data.toString())
            hellos.push(hello)
            ws.send(JSON.stringify({ type: 'welcome', protocol: welcomeProtocol, computerId: 'c1' }))
            ws.on('message', more => frames.push(JSON.parse(more.toString())))
        })
    })
    await new Promise(done => engine.once('listening', done))
    enginePort = (engine.address() as AddressInfo).port
    hubAnswer = () => ({ status: 200, body: { socketUrl: `ws://127.0.0.1:${enginePort}/remote/ws?ticket=t`, computer: { id: 'c1', handle: 'pc', name: 'PC' } } })
    hub = createServer((req, res) => {
        let raw = ''
        req.on('data', chunk => (raw += chunk))
        req.on('end', () => {
            hubCalls.push({ authorization: req.headers.authorization, body: raw ? JSON.parse(raw) : null })
            const answer = hubAnswer()
            res.writeHead(answer.status, { 'content-type': 'application/json', ...(answer.retryAfter ? { 'retry-after': answer.retryAfter } : {}) })
            res.end(JSON.stringify(answer.body ?? {}))
        })
    })
    await new Promise<void>(done => hub.listen(0, '127.0.0.1', done))
    hubOrigin = `http://127.0.0.1:${(hub.address() as AddressInfo).port}`
})

afterEach(async () => {
    for (const worker of workers) worker.shutdown()
    for (const ws of sockets) ws.terminate()
    await new Promise(done => engine.close(done))
    hub.closeAllConnections()
    await new Promise(done => hub.close(done))
})

function startWorker(overrides: { paused?: boolean; pingIntervalMs?: number; capabilities?: RemoteCapability[]; adminSupported?: boolean; sudoPassword?: string; admin?: LentAdmin; callMain?: ComputerWorkerOptions['callMain']; path?: string; sudoProgram?: string } = {}) {
    const worker = new ComputerWorker({
        dataDir,
        appVersion: '0.2.0',
        settings: { paused: overrides.paused ?? false, workDir, capabilities: overrides.capabilities ?? ['shell'], adminSupported: overrides.adminSupported, admin: overrides.admin, sudoPassword: overrides.sudoPassword ?? null },
        send: message => messages.push(message),
        env: Promise.resolve({ ...process.env, SHELL: '/bin/sh', ...(overrides.path ? { PATH: overrides.path } : {}) }),
        pingIntervalMs: overrides.pingIntervalMs,
        sudoProgram: overrides.sudoProgram,
        callMain: overrides.callMain,
    })
    workers.push(worker)
    worker.setLinks([{ computerId: 'c1', hubOrigin, token: 'rrn_computer_secret' }])
    return worker
}

const lastState = (): WorkerLinkState | undefined =>
    messages
        .filter((message): message is Extract<WorkerToMain, { type: 'state' }> => message.type === 'state')
        .at(-1)
        ?.links.find(link => link.computerId === 'c1')

function request(ws: WebSocket, id: string, method: string, params: unknown): Promise<Record<string, unknown>> {
    return new Promise(resolve => {
        const listener = (data: Buffer) => {
            const frame = JSON.parse(data.toString())
            if (frame.type === 'res' && frame.id === id) {
                ws.off('message', listener)
                resolve(frame)
            }
        }
        ws.on('message', listener)
        ws.send(JSON.stringify({ type: 'req', id, method, params }))
    })
}

describe('a linked computer', () => {
    it('trades its token for the socket, says hello with what it is, and goes online', async () => {
        startWorker()
        await vi.waitFor(() => expect(lastState()?.status).toBe('online'), { timeout: 10_000 })
        expect(hubCalls[0]).toEqual({ authorization: 'Bearer rrn_computer_secret', body: { appVersion: '0.2.0' } })
        expect(hellos[0]).toMatchObject({ type: 'hello', protocol: { min: 1, max: REMOTE_PROTOCOL_MAX }, app: { version: '0.2.0' }, capabilities: ['shell'], paused: false, facts: { workDir, os: expect.any(String), adminSupported: false } })
    })

    it('says whether Admin commands can be switched on there', async () => {
        startWorker({ adminSupported: true })
        await vi.waitFor(() => expect(hellos[0]).toMatchObject({ facts: { adminSupported: true } }), { timeout: 10_000 })
    })

    it.runIf(process.platform !== 'win32')('runs a command the engine sends in its working folder, and logs who asked', async () => {
        startWorker()
        await vi.waitFor(() => expect(lastState()?.status).toBe('online'), { timeout: 10_000 })
        const answer = await request(sockets[0], 'r1', 'exec.run', { execId: 'e1', command: 'pwd && echo "été"', timeoutMs: 5_000, author: 'Claire' })
        expect(answer).toMatchObject({ ok: true, result: { exitCode: 0, stdout: `${realpathSync(workDir)}\nété\n` } })
        expect(messages.find(message => message.type === 'activity')).toMatchObject({ entry: { computerId: 'c1', author: 'Claire', kind: 'command', outcome: 'ok' } })
    })

    it('refuses what the person switched off, a method it does not know, and a request out of shape', async () => {
        startWorker()
        await vi.waitFor(() => expect(lastState()?.status).toBe('online'), { timeout: 10_000 })
        expect(await request(sockets[0], 'r1', 'fs.list', { path: '/' })).toMatchObject({ ok: false, error: { code: 'capability_off' } })
        expect(await request(sockets[0], 'r2', 'teleport', {})).toMatchObject({ ok: false, error: { code: 'unsupported' } })
        expect(await request(sockets[0], 'r3', 'exec.run', { command: 'ls' })).toMatchObject({ ok: false, error: { code: 'invalid' } })
        expect(await request(sockets[0], 'r4', 'exec.run', { execId: 'e', command: 'ls', cwd: '/no/such/folder', timeoutMs: 1000 })).toMatchObject({ ok: false, error: { code: 'not_found' } })
        expect(await request(sockets[0], 'r5', 'info', {})).toMatchObject({ ok: true, result: { paused: false } })
    })

    it.runIf(process.platform !== 'win32')('pauses at once: tells the engine, stops what runs, refuses the rest, and answers info still', async () => {
        const worker = startWorker()
        await vi.waitFor(() => expect(lastState()?.status).toBe('online'), { timeout: 10_000 })
        const running = request(sockets[0], 'r1', 'exec.run', { execId: 'e1', command: 'sleep 20', timeoutMs: 30_000 })
        await new Promise(done => setTimeout(done, 200))
        worker.setSettings({ paused: true, workDir, capabilities: ['shell'] })
        expect(await running).toMatchObject({ ok: false, error: { code: 'paused' } })
        await vi.waitFor(() => expect(frames).toContainEqual({ type: 'event', event: 'status', paused: true, capabilities: ['shell'] }))
        expect(await request(sockets[0], 'r2', 'exec.run', { execId: 'e2', command: 'echo hi', timeoutMs: 1000 })).toMatchObject({ ok: false, error: { code: 'paused' } })
        expect(await request(sockets[0], 'r3', 'info', {})).toMatchObject({ ok: true, result: { paused: true } })
    })

    it.runIf(process.platform !== 'win32')('cancels a command the engine gave up on', async () => {
        startWorker()
        await vi.waitFor(() => expect(lastState()?.status).toBe('online'), { timeout: 10_000 })
        const running = request(sockets[0], 'r1', 'exec.run', { execId: 'e1', command: 'sleep 20', timeoutMs: 30_000 })
        await new Promise(done => setTimeout(done, 200))
        expect(await request(sockets[0], 'r2', 'exec.cancel', { execId: 'e1' })).toMatchObject({ ok: true, result: { cancelled: true } })
        expect(await running).toMatchObject({ ok: false, error: { code: 'cancelled' } })
        expect(await request(sockets[0], 'r3', 'exec.cancel', { execId: 'nope' })).toMatchObject({ ok: true, result: { cancelled: false } })
    })

    it('stops for good when the hub says the link is gone', async () => {
        hubAnswer = () => ({ status: 401, body: { error: 'revoked' } })
        startWorker()
        await vi.waitFor(() => expect(messages).toContainEqual({ type: 'revoked', computerId: 'c1' }))
        await new Promise(done => setTimeout(done, 1500))
        expect(hubCalls).toHaveLength(1)
        expect(lastState()?.status).toBe('revoked')
    })

    it('stops for good when the engine closes with revoked', async () => {
        startWorker()
        await vi.waitFor(() => expect(lastState()?.status).toBe('online'), { timeout: 10_000 })
        sockets[0].close(REMOTE_CLOSE.revoked, 'revoked')
        await vi.waitFor(() => expect(lastState()?.status).toBe('revoked'))
        await new Promise(done => setTimeout(done, 1500))
        expect(hubCalls).toHaveLength(1)
    })

    it('comes back after the engine drops it, asking the hub again', async () => {
        startWorker()
        await vi.waitFor(() => expect(lastState()?.status).toBe('online'), { timeout: 10_000 })
        sockets[0].terminate()
        await vi.waitFor(() => expect(lastState()?.status).toBe('offline'))
        await vi.waitFor(() => expect(hellos).toHaveLength(2), { timeout: 10_000 })
        await vi.waitFor(() => expect(lastState()?.status).toBe('online'))
        expect(hubCalls).toHaveLength(2)
    })

    it('waits as long as the hub asks when the box cannot take it yet', async () => {
        hubAnswer = () => ({ status: 503, body: { error: 'engine-update' }, retryAfter: '120' })
        startWorker()
        await vi.waitFor(() => expect(lastState()?.status).toBe('offline'))
        const state = lastState()!
        expect(state.error).toBe('engine-update')
        expect(Date.parse(state.retryAt!) - Date.now()).toBeGreaterThan(100_000)
    })

    it('retries with a growing delay while the hub is down', async () => {
        hub.close()
        hub.closeAllConnections()
        startWorker()
        await vi.waitFor(() => expect(lastState()?.status).toBe('offline'))
        const first = Date.parse(lastState()!.retryAt!) - Date.parse(lastState()!.since)
        await vi.waitFor(() => expect(Date.parse(lastState()!.retryAt!) - Date.parse(lastState()!.since)).toBeGreaterThan(first), { timeout: 10_000 })
        expect(lastState()!.error).toMatch(/hub unreachable/)
    })

    it('hangs up on an engine that stopped answering its pings, and comes back', async () => {
        const deaf = new WebSocketServer({ port: 0, autoPong: false })
        let deafHellos = 0
        deaf.on('connection', ws => {
            ws.once('message', () => {
                deafHellos += 1
                ws.send(JSON.stringify({ type: 'welcome', protocol: 1, computerId: 'c1' }))
            })
        })
        await new Promise(done => deaf.once('listening', done))
        hubAnswer = () => ({ status: 200, body: { socketUrl: `ws://127.0.0.1:${(deaf.address() as AddressInfo).port}/remote/ws` } })
        startWorker({ pingIntervalMs: 100 })
        await vi.waitFor(() => expect(deafHellos).toBeGreaterThanOrEqual(2), { timeout: 10_000 })
        for (const client of deaf.clients) client.terminate()
        await new Promise(done => deaf.close(done))
    })

    it('drops a link the person removed, and connects one added', async () => {
        const worker = startWorker()
        await vi.waitFor(() => expect(lastState()?.status).toBe('online'), { timeout: 10_000 })
        worker.setLinks([])
        await vi.waitFor(() => expect(worker.states()).toEqual([]))
        worker.setLinks([{ computerId: 'c1', hubOrigin, token: 'rrn_computer_other' }])
        await vi.waitFor(() => expect(hubCalls.at(-1)?.authorization).toBe('Bearer rrn_computer_other'), { timeout: 10_000 })
    })

    it('says hello again with its new working folder', async () => {
        const worker = startWorker()
        await vi.waitFor(() => expect(lastState()?.status).toBe('online'), { timeout: 10_000 })
        worker.setSettings({ paused: false, workDir: join(dataDir, 'Elsewhere'), capabilities: ['shell'] })
        await vi.waitFor(() => expect(hellos.at(-1)).toMatchObject({ facts: { workDir: join(dataDir, 'Elsewhere') } }), { timeout: 10_000 })
    })

    describe('an MCP server', () => {
        // Answers every JSON-RPC line with its id, the text it got and its own pid, and says on stderr that it started.
        const echoServer = [
            '-e',
            "process.stderr.write('echo up'); require('readline').createInterface({ input: process.stdin }).on('line', line => { const m = JSON.parse(line); process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { got: m.params.text, pid: process.pid } }) + '\\n') })",
        ]
        const outputs = () => frames.filter(frame => frame.event === 'mcp.output')
        const replies = () =>
            outputs()
                .map(frame => frame.data as string)
                .join('')
                .split('\n')
                .filter(Boolean)
                .map(line => JSON.parse(line) as { id: number; result: { got: string; pid: number } })

        async function online() {
            welcomeProtocol = 2
            const worker = startWorker({ capabilities: ['shell', 'mcp'] })
            await vi.waitFor(() => expect(lastState()?.status).toBe('online'), { timeout: 10_000 })
            return worker
        }

        it('is announced only once the engine said it speaks protocol 2', async () => {
            await online()
            expect(hellos[0]).toMatchObject({ capabilities: ['shell'] })
            await vi.waitFor(() => expect(frames).toContainEqual(expect.objectContaining({ type: 'event', event: 'status', capabilities: ['shell', 'mcp'] })))
        })

        it('stays unannounced to an engine of protocol 1, which would refuse it', async () => {
            const worker = startWorker({ capabilities: ['shell', 'mcp'] })
            await vi.waitFor(() => expect(lastState()?.status).toBe('online'), { timeout: 10_000 })
            worker.setSettings({ paused: true, workDir, capabilities: ['shell', 'mcp'] })
            await vi.waitFor(() => expect(frames).toContainEqual({ type: 'event', event: 'status', paused: true, capabilities: ['shell'] }))
            expect(hellos[0]).toMatchObject({ capabilities: ['shell'] })
        })

        it('starts the program, writes the lines in the order they came, and sends back what it prints', async () => {
            await online()
            expect(await request(sockets[0], 's', 'mcp.start', { procId: 'p1', command: process.execPath, args: echoServer, author: 'Claire' })).toMatchObject({ ok: true, result: { pid: expect.any(Number) } })
            const lines = Array.from({ length: 20 }, (_, id) => JSON.stringify({ jsonrpc: '2.0', id, method: 'echo', params: { text: `été ${id}` } }) + '\n')
            lines.forEach((data, index) => sockets[0].send(JSON.stringify({ type: 'req', id: `w${index}`, method: 'mcp.send', params: { procId: 'p1', data } })))
            await vi.waitFor(() => expect(replies()).toHaveLength(20), { timeout: 10_000 })
            expect(replies().map(reply => reply.result.got)).toEqual(lines.map((_, id) => `été ${id}`))
            expect(outputs().map(frame => frame.seq)).toEqual(outputs().map((_, index) => index))
            expect(replies()[0].result.pid).not.toBe(process.pid)
            expect(messages.find(message => message.type === 'activity' && message.entry.kind === 'mcp')).toMatchObject({ entry: { author: 'Claire', outcome: 'ok' } })
        })

        it('stops it when the engine says so, and tells it ended with what it said on stderr', async () => {
            await online()
            await request(sockets[0], 's', 'mcp.start', { procId: 'p1', command: process.execPath, args: echoServer })
            await request(sockets[0], 'w0', 'mcp.send', { procId: 'p1', data: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'echo', params: { text: 'up?' } }) + '\n' })
            await vi.waitFor(() => expect(replies()).toHaveLength(1), { timeout: 10_000 })
            expect(await request(sockets[0], 'x', 'mcp.stop', { procId: 'p1' })).toMatchObject({ ok: true, result: { stopped: true } })
            await vi.waitFor(() => expect(frames).toContainEqual(expect.objectContaining({ event: 'mcp.exited', procId: 'p1', stderr: 'echo up' })), { timeout: 10_000 })
            expect(await request(sockets[0], 'w', 'mcp.send', { procId: 'p1', data: '{}\n' })).toMatchObject({ ok: false, error: { code: 'not_found' } })
        })

        it.runIf(process.platform !== 'win32')('stops it when the person pauses the computer', async () => {
            const worker = await online()
            await request(sockets[0], 's', 'mcp.start', { procId: 'p1', command: process.execPath, args: echoServer })
            worker.setSettings({ paused: true, workDir, capabilities: ['shell', 'mcp'] })
            await vi.waitFor(() => expect(frames).toContainEqual(expect.objectContaining({ event: 'mcp.exited', procId: 'p1' })), { timeout: 10_000 })
        })

        it.runIf(process.platform !== 'win32')('stops it when the link drops, and refuses one the computer cannot start', async () => {
            await online()
            const started = await request(sockets[0], 's', 'mcp.start', { procId: 'p1', command: process.execPath, args: echoServer })
            const pid = (started.result as { pid: number }).pid
            expect(await request(sockets[0], 'n', 'mcp.start', { procId: 'p2', command: 'no-such-mcp-server-anywhere' })).toMatchObject({ ok: false, error: { code: 'not_found' } })
            sockets[0].terminate()
            await vi.waitFor(
                () => {
                    expect(() => process.kill(pid, 0)).toThrow()
                },
                { timeout: 10_000 },
            )
        })

        it('is refused when the person switched it off', async () => {
            welcomeProtocol = 2
            startWorker({ capabilities: ['shell'] })
            await vi.waitFor(() => expect(lastState()?.status).toBe('online'), { timeout: 10_000 })
            expect(await request(sockets[0], 's', 'mcp.start', { procId: 'p1', command: process.execPath, args: echoServer })).toMatchObject({ ok: false, error: { code: 'capability_off' } })
        })
    })

    // A `sudo` that keeps its credential per parent process, like the real one without a terminal (fake-sudo.ts).
    describe.runIf(process.platform !== 'win32')('Admin commands', () => {
        const sudo = fakeSudo('s3cret')

        const LENT: LentAdmin = { c1: { until: null } }
        // What the main process answers once it has read the hub.
        let checked: AdminCheck
        beforeEach(() => {
            checked = { on: true }
        })

        async function online(sudoPassword: string | undefined, admin: LentAdmin = LENT) {
            welcomeProtocol = 3
            startWorker({ capabilities: ['shell', 'jobs'], admin, sudoPassword, path: sudo.path, sudoProgram: sudo.program, callMain: async () => checked })
            await vi.waitFor(() => expect(lastState()?.status).toBe('online'), { timeout: 10_000 })
        }

        it('are announced only once the engine said it speaks protocol 3', async () => {
            await online('s3cret')
            expect(hellos[0]).toMatchObject({ capabilities: ['shell', 'jobs'] })
            await vi.waitFor(() => expect(frames).toContainEqual(expect.objectContaining({ type: 'event', event: 'status', capabilities: ['shell', 'jobs', 'admin'] })))
        })

        it('stay unannounced to an engine of protocol 2', async () => {
            welcomeProtocol = 2
            const worker = startWorker({ capabilities: ['shell', 'mcp'], admin: LENT, sudoPassword: 's3cret', path: sudo.path, sudoProgram: sudo.program })
            await vi.waitFor(() => expect(lastState()?.status).toBe('online'), { timeout: 10_000 })
            await vi.waitFor(() => expect(frames).toContainEqual(expect.objectContaining({ type: 'event', event: 'status', capabilities: ['shell', 'mcp'] })))
            worker.setSettings({ paused: true, workDir, capabilities: ['shell', 'mcp'], admin: LENT, sudoPassword: 's3cret' })
            await vi.waitFor(() => expect(frames).toContainEqual({ type: 'event', event: 'status', paused: true, capabilities: ['shell', 'mcp'] }))
        })

        it('let the sudo a command writes run, sudo -n included, without the command reading the password', async () => {
            await online('s3cret')
            const answer = await request(sockets[0], 'r1', 'exec.run', { execId: 'e1', command: 'ls >/dev/null && sudo -n id -u', timeoutMs: 5_000 })
            expect(answer).toMatchObject({ ok: true, result: { exitCode: 0, stdout: 'as root: -n id -u\n' } })
            const reading = await request(sockets[0], 'r2', 'exec.run', { execId: 'e2', command: 'sudo -n true; cat <&3; env', timeoutMs: 5_000 })
            const { stdout, stderr } = reading.result as { stdout: string; stderr: string }
            expect(stdout + stderr).not.toContain('s3cret')
        })

        // `s"udo"` is sudo to the shell, not to the reading: such a command is not authenticated, so its sudo fails.
        it('never authenticate a command that does not plainly run sudo', async () => {
            await online('s3cret')
            const answer = await request(sockets[0], 'r1', 'exec.run', { execId: 'e1', command: 's"udo" -n true', timeoutMs: 5_000 })
            expect(answer).toMatchObject({ ok: true, result: { exitCode: 1, stderr: expect.stringContaining('a password is required') } })
        })

        it('run nothing with sudo once the hub says they were taken back, whatever the engine believes', async () => {
            await online('s3cret')
            checked = { on: false }
            expect(await request(sockets[0], 'r1', 'exec.run', { execId: 'e1', command: 'sudo -n true', timeoutMs: 5_000 })).toMatchObject({ ok: false, error: { code: 'capability_off', message: expect.stringContaining('off on this computer for this workspace') } })
            expect(await request(sockets[0], 'r2', 'job.start', { command: 'sudo -n true' })).toMatchObject({ ok: false, error: { code: 'capability_off' } })
            expect(messages.filter(message => message.type === 'activity').map(message => message.entry.outcome)).toEqual(['refused', 'refused'])
            expect(await request(sockets[0], 'r3', 'exec.run', { execId: 'e3', command: 'echo hi', timeoutMs: 5_000 })).toMatchObject({ ok: true })
        })

        it('run nothing with sudo while the hub cannot be asked, and say so', async () => {
            await online('s3cret')
            checked = { on: false, unchecked: true }
            expect(await request(sockets[0], 'r1', 'exec.run', { execId: 'e1', command: 'sudo -n true', timeoutMs: 5_000 })).toMatchObject({ ok: false, error: { code: 'capability_off', message: expect.stringContaining('could not reach Rerun') } })
        })

        // Lent to another workspace, or until an hour gone by: even told yes, the password stays here.
        it.each([{ other: { until: null } }, { c1: { until: '2026-01-01T00:00:00.000Z' } }] as LentAdmin[])('give no password to a workspace they are not lent to now: %o', async admin => {
            await online('s3cret', admin)
            const answer = await request(sockets[0], 'r1', 'exec.run', { execId: 'e1', command: 'sudo -n true', timeoutMs: 5_000 })
            expect(answer).toMatchObject({ ok: true, result: { exitCode: 1, stderr: expect.stringContaining('a password is required') } })
            expect(JSON.stringify([hellos, frames])).not.toContain('"admin"')
        })

        it('answer an engine that says to read the hub again with what was read, never with what it wants', async () => {
            await online('s3cret')
            checked = { on: false }
            expect(await request(sockets[0], 'r1', 'admin.sync', { on: true, until: null })).toMatchObject({ ok: true, result: { on: false } })
        })

        it('let the sudo of a job run', async () => {
            await online('s3cret')
            const started = await request(sockets[0], 'j1', 'job.start', { command: 'sudo -n whoami' })
            const jobId = (started.result as { job: { id: string } }).job.id
            await vi.waitFor(() => expect(frames).toContainEqual(expect.objectContaining({ event: 'job.finished', job: expect.objectContaining({ id: jobId, state: 'succeeded' }) })), { timeout: 10_000 })
            const logs = await request(sockets[0], 'j2', 'job.logs', { jobId })
            expect((logs.result as { output: string }).output).toBe('as root: -n whoami\n')
        })
    })
})
