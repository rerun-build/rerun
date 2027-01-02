// @vitest-environment happy-dom
import type { TerminalServerFrame, TerminalKind } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TerminalLink } from './terminal-link'
import type { ConnectTerminal, TerminalStatus } from './types'

class FakeSocket {
    static readonly OPEN = 1
    static opened: FakeSocket[] = []
    readyState = 1
    sent: unknown[] = []
    onmessage: ((event: { data: unknown }) => void) | null = null
    onclose: (() => void) | null = null
    constructor(readonly url: string) {
        FakeSocket.opened.push(this)
    }
    send(data: string) {
        this.sent.push(JSON.parse(data))
    }
    close() {
        this.readyState = 3
        this.onclose?.()
    }
    says(frame: TerminalServerFrame) {
        this.onmessage?.({ data: JSON.stringify(frame) })
    }
}

let statuses: TerminalStatus[]
let screen: string
let size: { cols: number; rows: number }
const connect = vi.fn<ConnectTerminal>()
const socket = () => FakeSocket.opened.at(-1)!
const states = () => statuses.map(({ state }) => state)

function linkTo(kind: TerminalKind) {
    return new TerminalLink({
        kind,
        connect,
        size: () => size,
        write: (data, read) => {
            screen += data
            read()
        },
        clear: () => (screen = ''),
        onStatus: status => statuses.push(status),
    })
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('WebSocket', FakeSocket)
    FakeSocket.opened = []
    statuses = []
    screen = ''
    size = { cols: 80, rows: 24 }
    connect.mockReset().mockImplementation(async () => ({ ok: true, socketUrl: `wss://host.test/ws?ticket=${connect.mock.calls.length}` }))
})
afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe('a shell', () => {
    it('opens at the size of the window, reads what comes and sends what is typed', async () => {
        const link = linkTo('shell')
        await link.open()
        expect(socket().url).toBe('wss://host.test/ws?ticket=1&cols=80&rows=24')
        size = { cols: 100, rows: 30 }
        socket().says({ type: 'opened', title: 'zsh' })
        socket().says({ type: 'output', data: '$ ' })
        link.input('ls\r')
        link.resize({ cols: 100, rows: 30 })
        expect(screen).toBe('$ ')
        expect(statuses).toEqual([{ state: 'connecting' }, { state: 'live', title: 'zsh' }])
        expect(socket().sent).toEqual([
            { type: 'resize', cols: 100, rows: 30 },
            { type: 'ack', chars: 2 },
            { type: 'input', data: 'ls\r' },
        ])
    })

    it('sends the size it took while it was opening once the other end can take it', async () => {
        const link = linkTo('shell')
        await link.open()
        size = { cols: 100, rows: 30 }
        link.resize(size)
        expect(socket().sent).toEqual([])
        socket().says({ type: 'opened', title: 'zsh' })
        link.resize(size)
        expect(socket().sent).toEqual([{ type: 'resize', cols: 100, rows: 30 }])
    })

    it('says nothing of a size that did not change', async () => {
        const link = linkTo('shell')
        await link.open()
        socket().says({ type: 'opened', title: 'zsh' })
        link.resize(size)
        expect(socket().sent).toEqual([])
    })

    it('sends a long paste in pieces the engine takes', async () => {
        const link = linkTo('shell')
        await link.open()
        link.input('x'.repeat(150_000))
        expect(socket().sent.map(frame => (frame as { data: string }).data.length)).toEqual([65_536, 65_536, 18_928])
    })

    it('never opens another one by itself once the network dropped it', async () => {
        const link = linkTo('shell')
        await link.open()
        socket().says({ type: 'opened', title: 'zsh' })
        socket().close()
        await vi.advanceTimersByTimeAsync(60_000)
        expect(states()).toEqual(['connecting', 'live', 'dropped'])
        link.reconnect()
        await vi.advanceTimersByTimeAsync(0)
        expect(socket().url).toContain('ticket=2')
    })

    it('says how it ended, and why it was refused', async () => {
        const link = linkTo('shell')
        await link.open()
        socket().says({ type: 'exited', exitCode: null, reason: 'switched_off' })
        expect(statuses.at(-1)).toEqual({ state: 'over', reason: 'switched_off', exitCode: null })
        connect.mockResolvedValue({ ok: false, code: 'terminalNotAllowed', error: 'no', denied: 'forbidden' } as never)
        await link.open()
        expect(statuses.at(-1)).toMatchObject({ state: 'refused', denied: true, refusal: { code: 'terminalNotAllowed' } })
        expect(FakeSocket.opened).toHaveLength(1)
    })

    it('opens nothing once its tab was closed', async () => {
        const link = linkTo('shell')
        const opening = link.open()
        link.close()
        await opening
        expect(FakeSocket.opened).toHaveLength(0)
    })
})

describe('a job', () => {
    it('is picked up by itself after a drop, its log printed again from the start', async () => {
        const link = linkTo('job')
        await link.open()
        socket().says({ type: 'output', data: 'frame 1\n' })
        socket().says({ type: 'opened', title: 'render.sh' })
        socket().close()
        expect(states()).toEqual(['connecting', 'live', 'connecting'])
        await vi.advanceTimersByTimeAsync(1_000)
        socket().says({ type: 'output', data: 'frame 1\nframe 2\n' })
        socket().says({ type: 'opened', title: 'render.sh' })
        expect(screen).toBe('frame 1\nframe 2\n')
        expect(states().at(-1)).toBe('live')
    })

    it('gives up after a few tries, and stays ended once it ended', async () => {
        connect.mockRejectedValue(new Error('offline'))
        const link = linkTo('job')
        await link.open()
        await vi.advanceTimersByTimeAsync(60_000)
        expect(connect).toHaveBeenCalledTimes(5)
        expect(states().at(-1)).toBe('dropped')

        connect.mockResolvedValue({ ok: true, socketUrl: 'wss://host.test/ws?ticket=x' })
        link.reconnect()
        await vi.advanceTimersByTimeAsync(0)
        socket().says({ type: 'exited', exitCode: 0, reason: 'ended' })
        await vi.advanceTimersByTimeAsync(60_000)
        expect(statuses.at(-1)).toEqual({ state: 'over', reason: 'ended', exitCode: 0 })
    })
})
