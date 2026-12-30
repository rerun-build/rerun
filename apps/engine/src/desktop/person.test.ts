import { createHmac } from 'node:crypto'
import { createServer as createHttpServer, type Server } from 'node:http'
import { createServer as createTcpServer, type AddressInfo, type Socket } from 'node:net'
import { vi } from 'vitest'

process.env.RERUN_API_KEY = 'box-key'
const state = vi.hoisted(() => ({ vncPort: 0 }))
vi.mock('./session.js', () => ({ ensureDesktop: async () => ({ display: ':42', vncPort: state.vncPort }), viewerJoined() {}, viewerLeft() {}, driverJoined() {}, driverLeft() {}, driverActed() {} }))
vi.mock('../agents/loader.js', () => ({ agentExists: () => true }))
vi.mock('../lib/logger.js', () => ({ logger: { info() {}, warn() {} } }))

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')
const { WebSocket } = await import('ws')
const { desktopUpgradeHandler } = await import('./bridge.js')
const { attachUpgradeRouter } = await import('../http/upgrade.js')
const { NO_ACCESS, personHub } = await import('../runtime/__fixtures__/person-hub.js')

const KEY_EVENT = Buffer.from([4, 1, 0, 0, 0, 0, 0, 97])
const MAY_SEE = { computer: true, run: null }
const listen = (server: { listen: (port: number, host: string, done: () => void) => unknown; address: () => unknown }) => new Promise<number>(done => server.listen(0, '127.0.0.1', () => done((server.address() as AddressInfo).port)))
const wait = (ms: number) => new Promise(done => setTimeout(done, ms))

let hub: ReturnType<typeof personHub>
let http: Server
let vnc: ReturnType<typeof createTcpServer>
let base: string
let sockets: Socket[]
let typed: Buffer

function ticket(person?: string): string {
    const payload = Buffer.from(JSON.stringify({ exp: Date.now() + 60_000, agent: 'a1', mode: 'drive', ...(person ? { person } : {}) })).toString('base64url')
    return `${payload}.${createHmac('sha256', 'box-key').update(payload).digest('base64url')}`
}

async function open(person?: string) {
    const ws = new WebSocket(`${base}/desktop/ws?ticket=${encodeURIComponent(ticket(person))}`)
    await new Promise((done, failed) => {
        ws.once('open', done)
        ws.once('error', failed)
    })
    return ws
}

beforeEach(async () => {
    hub = personHub()
    sockets = []
    typed = Buffer.alloc(0)
    vnc = createTcpServer(socket => {
        sockets.push(socket)
        socket.on('data', chunk => (typed = Buffer.concat([typed, chunk])))
    })
    state.vncPort = await listen(vnc)
    http = createHttpServer((_request, response) => response.end())
    attachUpgradeRouter(http, { '/desktop/ws': desktopUpgradeHandler({ checkEveryMs: 20, silentForMs: 300 }) })
    base = `ws://127.0.0.1:${await listen(http)}`
})

afterEach(async () => {
    hub.off()
    for (const socket of sockets) socket.destroy()
    await new Promise(done => vnc.close(done))
    http.closeAllConnections()
    await new Promise(done => http.close(done))
})

describe('the screen a person has open', () => {
    it('closes once they may not see it any more, and no key of theirs reaches it after that', async () => {
        hub.answer = MAY_SEE
        const ws = await open('member-b')
        await vi.waitFor(() => expect(sockets).toHaveLength(1))
        ws.send(KEY_EVENT)
        await vi.waitFor(() => expect(typed).toHaveLength(KEY_EVENT.length))

        hub.answer = NO_ACCESS
        await vi.waitFor(() => expect(ws.readyState).toBe(WebSocket.CLOSED))
        await vi.waitFor(() => expect(sockets[0]!.destroyed).toBe(true))
        expect(typed).toHaveLength(KEY_EVENT.length)
        expect(hub.asked[0]).toEqual({ personId: 'member-b', agentId: 'a1' })
    })

    it('never opens for a person whose access went between the ticket and its use', async () => {
        hub.answer = NO_ACCESS
        const ws = await open('member-b')
        await vi.waitFor(() => expect(ws.readyState).toBe(WebSocket.CLOSED))
        expect(sockets).toHaveLength(0)
    })

    it('stays open as long as they may see it', async () => {
        hub.answer = MAY_SEE
        const ws = await open('member-b')
        await vi.waitFor(() => expect(hub.asked.length).toBeGreaterThan(5))
        expect(ws.readyState).toBe(WebSocket.OPEN)
        ws.close()
        await wait(60)
        const asked = hub.asked.length
        await wait(100)
        expect(hub.asked).toHaveLength(asked)
    })

    it('outlives a hub that restarts, not one that stays silent', async () => {
        hub.answer = MAY_SEE
        const ws = await open('member-b')
        hub.answer = 'silent'
        await wait(100)
        expect(ws.readyState).toBe(WebSocket.OPEN)
        hub.answer = MAY_SEE
        await wait(350)
        expect(ws.readyState).toBe(WebSocket.OPEN)
        hub.answer = 'silent'
        await vi.waitFor(() => expect(ws.readyState).toBe(WebSocket.CLOSED), { timeout: 3_000 })
    })

    // Signed with the key of the machine, which every coworker of it can read.
    it('never opens on a ticket that names nobody, once the hub answers', async () => {
        hub.answer = MAY_SEE
        const ws = await open()
        await vi.waitFor(() => expect(ws.readyState).toBe(WebSocket.CLOSED))
        expect(sockets).toHaveLength(0)
    })

    it('is left alone under a hub that predates the question, whoever its ticket names', async () => {
        hub.answer = 'predates'
        const named = await open('member-b')
        const unnamed = await open()
        await wait(400)
        expect(named.readyState).toBe(WebSocket.OPEN)
        expect(unnamed.readyState).toBe(WebSocket.OPEN)
        named.close()
        unnamed.close()
    })
})
