import { createHmac } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { createServer as createHttpServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { EngineTerminal, TerminalClientFrame, TerminalServerFrame, TerminalTarget } from '@rerun/contracts'

const KEY = 'box-key'
process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-terminal-'))
process.env.RERUN_API_KEY = KEY
process.env.RERUN_HUB_BASE_URL = 'http://terminal-hub.test'
process.env.RERUN_REMOTE_COMPUTERS = 'on'

const { afterAll, beforeAll, beforeEach, describe, expect, it, vi } = await import('vitest')
const { WebSocket, WebSocketServer } = await import('ws')
const { attachUpgradeRouter, refuseUpgrade } = await import('../http/upgrade.js')
const { connectFakeComputer } = await import('../remote/__fixtures__/fake-computer.js')
const { liveConnection } = await import('../remote/registry.js')
const { acceptComputer } = await import('../remote/socket.js')
const { terminalUpgradeHandler } = await import('./socket.js')

const studio = { id: '7c8a1c8e-54c5-4c47-9a0e-2f4f4a1f0a11', handle: 'studio-pc', name: 'Studio PC' }
const MACHINE: TerminalTarget = { kind: 'machine' }
const COMPUTER: TerminalTarget = { kind: 'computer', computerId: studio.id }

const hub = { answer: (_opening: boolean): EngineTerminal | 'silent' => ({ allowed: false }), asked: [] as { grant: string; opening: boolean }[] }
let http: Server
let computers: InstanceType<typeof WebSocketServer>
let base: string
let grants = 0

const granted = (target: TerminalTarget) => () => ({ allowed: true as const, target, author: 'Claire' })

function ticket(claims: Record<string, unknown> = {}, key = KEY): string {
    const payload = Buffer.from(JSON.stringify({ aud: 'terminal', exp: Date.now() + 60_000, grant: `grant-${(grants += 1)}`, ...claims })).toString('base64url')
    return `${payload}.${createHmac('sha256', key).update(payload).digest('base64url')}`
}

async function open(raw = ticket()) {
    const ws = new WebSocket(`${base}/desktop/ws?cols=90&rows=20&ticket=${raw}`)
    const frames: TerminalServerFrame[] = []
    let refused: number | null = null
    ws.on('message', data => frames.push(JSON.parse(data.toString()) as TerminalServerFrame))
    const closed = new Promise<void>(done => ws.once('close', () => done()))
    await new Promise<void>(done => {
        ws.once('open', () => done())
        ws.once('unexpected-response', (_request, response) => {
            refused = response.statusCode ?? 0
            done()
        })
        ws.once('error', () => done())
    })
    return {
        ws,
        frames,
        refused,
        closed,
        send: (frame: TerminalClientFrame) => ws.send(JSON.stringify(frame)),
        text: () => frames.map(frame => (frame.type === 'output' ? frame.data : '')).join(''),
        exit: () => frames.find(frame => frame.type === 'exited'),
        opened: () => vi.waitFor(() => expect(frames.find(frame => frame.type === 'opened')).toBeTruthy(), { timeout: 10_000 }),
    }
}

beforeAll(async () => {
    const passThrough = globalThis.fetch
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
        if (String(input) !== 'http://terminal-hub.test/api/engines/terminal') return passThrough(input, init)
        expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`)
        const asked = JSON.parse(String(init?.body)) as { grant: string; opening: boolean }
        hub.asked.push(asked)
        const answer = hub.answer(asked.opening)
        if (answer === 'silent') throw new TypeError('fetch failed')
        return Response.json(answer)
    })
    http = createHttpServer()
    attachUpgradeRouter(http, { '/desktop/ws': terminalUpgradeHandler({ otherwise: (_request, socket) => refuseUpgrade(socket, '418 A Screen'), checkEveryMs: 40, silentForMs: 200 }) })
    base = `ws://127.0.0.1:${await new Promise<number>(done => http.listen(0, '127.0.0.1', () => done((http.address() as AddressInfo).port)))}`
    computers = new WebSocketServer({ port: 0, host: '127.0.0.1' })
    await new Promise<void>(done => computers.once('listening', done))
    computers.on('connection', ws => acceptComputer(ws, studio))
})

afterAll(async () => {
    vi.unstubAllGlobals()
    http.closeAllConnections()
    await new Promise(done => http.close(done))
    computers.close()
})

beforeEach(() => {
    hub.asked.length = 0
    hub.answer = () => ({ allowed: false })
})

describe('who a terminal opens for', () => {
    it('hands the other tickets of the path to the screens, a forged or expired one included', async () => {
        expect((await open(ticket({ aud: undefined, agent: 'a1' }))).refused).toBe(418)
        expect((await open(ticket({}, 'another-key'))).refused).toBe(418)
        expect((await open(ticket({ exp: Date.now() - 1 }))).refused).toBe(418)
        expect(hub.asked).toHaveLength(0)
    })

    it('opens nothing on a ticket signed with the key of the machine alone: the hub has to know its grant', async () => {
        const terminal = await open(ticket({ grant: 'made-up', target: COMPUTER }))
        await terminal.closed
        expect(terminal.frames).toEqual([{ type: 'exited', exitCode: null, reason: 'forbidden' }])
        expect(hub.asked).toEqual([{ grant: 'made-up', opening: true }])
    })

    it('opens one terminal per grant, whatever ticket carries it', async () => {
        hub.answer = granted(MACHINE)
        const first = await open(ticket({ grant: 'once' }))
        await first.opened()
        expect((await open(ticket({ grant: 'once', exp: Date.now() + 90_000 }))).refused).toBe(401)
        first.ws.close()
    })

    it('opens nothing while the hub does not answer', async () => {
        hub.answer = () => 'silent'
        const terminal = await open()
        await terminal.closed
        expect(terminal.exit()).toMatchObject({ reason: 'failed' })
    })

    it('closes the terminal of someone who lost the right to it', async () => {
        hub.answer = granted(MACHINE)
        const terminal = await open()
        await terminal.opened()
        hub.answer = () => ({ allowed: false })
        await terminal.closed
        expect(terminal.exit()).toMatchObject({ reason: 'forbidden' })
    })

    it('outlives a hub that restarts, not one that stays away', async () => {
        hub.answer = granted(MACHINE)
        const terminal = await open()
        await terminal.opened()
        hub.answer = () => 'silent'
        await new Promise(done => setTimeout(done, 100))
        expect(terminal.ws.readyState).toBe(WebSocket.OPEN)
        await terminal.closed
        expect(terminal.exit()).toMatchObject({ reason: 'failed' })
    })
})

describe('a terminal on the machine', () => {
    it('is a real shell, of the size asked, without the secrets of the engine', async () => {
        hub.answer = granted(MACHINE)
        const terminal = await open()
        await terminal.opened()
        terminal.send({ type: 'input', data: 'stty size; echo "key=[$RERUN_API_KEY]"; echo "term=$TERM"\r' })
        await vi.waitFor(() => expect(terminal.text()).toContain('term=xterm-256color'), { timeout: 10_000 })
        expect(terminal.text()).toContain('20 90')
        expect(terminal.text()).toContain('key=[]')
        terminal.send({ type: 'input', data: 'exit 4\r' })
        await terminal.closed
        expect(terminal.exit()).toEqual({ type: 'exited', exitCode: 4, reason: 'ended' })
    })

    it('ends the shell, and what runs in it, when the person leaves', async () => {
        hub.answer = granted(MACHINE)
        const terminal = await open()
        await terminal.opened()
        terminal.send({ type: 'input', data: 'echo "pid=$$."; sleep 300\r' })
        await vi.waitFor(() => expect(terminal.text()).toMatch(/pid=\d+\./), { timeout: 10_000 })
        const pid = Number(/pid=(\d+)\./.exec(terminal.text())![1])
        terminal.ws.close()
        await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 10_000 })
    })
})

describe('a terminal on a linked computer', () => {
    it('carries what is typed and what is printed, and who opened it', async () => {
        const computer = await connectFakeComputer(`ws://127.0.0.1:${(computers.address() as AddressInfo).port}`, {
            handlers: {
                'terminal.open': () => ({ title: 'zsh' }),
                'terminal.input': params => {
                    computer.send({ type: 'event', event: 'terminal.output', termId: 'someone-else', data: 'not yours' })
                    computer.send({ type: 'event', event: 'terminal.output', termId: params.termId, data: `ran ${String(params.data)}` })
                    return { written: true }
                },
                'terminal.ack': () => ({ acked: true }),
                'terminal.close': () => ({ closed: true }),
            },
        })
        await computer.welcome
        computer.status(false, ['shell', 'terminal'])
        await vi.waitFor(() => expect(liveConnection(studio.id)?.offers('terminal')).toBe(true))

        hub.answer = granted(COMPUTER)
        const terminal = await open()
        await terminal.opened()
        expect(computer.requests[0]).toMatchObject({ method: 'terminal.open', params: { cols: 90, rows: 20, author: 'Claire' } })
        terminal.send({ type: 'input', data: 'ls\r' })
        await vi.waitFor(() => expect(terminal.text()).toBe('ran ls\r'))
        terminal.ws.close()
        await vi.waitFor(() => expect(computer.requests.at(-1)).toMatchObject({ method: 'terminal.close' }))

        const second = await open()
        await second.opened()
        await computer.close()
        await second.closed
        expect(second.exit()).toMatchObject({ reason: 'disconnected' })
    })

    it('says why it did not open: terminals are off on the computer, or it is offline', async () => {
        hub.answer = granted(COMPUTER)
        const offline = await open()
        await offline.closed
        expect(offline.exit()).toMatchObject({ reason: 'disconnected' })

        const computer = await connectFakeComputer(`ws://127.0.0.1:${(computers.address() as AddressInfo).port}`)
        await computer.welcome
        const off = await open()
        await off.closed
        expect(off.exit()).toMatchObject({ reason: 'switched_off' })
        await computer.close()
    })
})
