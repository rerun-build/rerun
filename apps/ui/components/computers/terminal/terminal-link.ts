import { parseRemoteFrame, TERMINAL_INPUT_MAX_CHARS, terminalServerFrameSchema, type TerminalClientFrame, type TerminalKind, type TerminalSize } from '@rerun/contracts'

import type { ConnectTerminal, TerminalStatus } from './types'

// A job prints again from its start, so it is picked up by itself. A shell ended with its socket.
const JOB_RETRY_MS = [1_000, 2_000, 5_000, 10_000]

type TerminalLinkDeps = {
    kind: TerminalKind
    connect: ConnectTerminal
    size: () => TerminalSize
    // `read` once it is on screen: what is not read yet holds the other end back.
    write: (data: string, read: () => void) => void
    clear: () => void
    onStatus: (status: TerminalStatus) => void
}

// One terminal seen from the page: its socket, and what happens when it goes away.
export class TerminalLink {
    private socket: WebSocket | null = null
    private attempt = 0
    private retries = 0
    private retry: ReturnType<typeof setTimeout> | undefined
    // The size the other end has. It takes none before it says it is open.
    private sent: TerminalSize | null = null

    constructor(private readonly deps: TerminalLinkDeps) {}

    reconnect(): void {
        this.retries = 0
        void this.open()
    }

    async open(): Promise<void> {
        this.close()
        const attempt = this.attempt
        const { connect, onStatus, size, write, clear } = this.deps
        onStatus({ state: 'connecting' })
        const answer = await connect().catch(() => null)
        if (attempt !== this.attempt) return
        if (!answer) return this.dropped()
        if (!answer.ok) return onStatus({ state: 'refused', refusal: answer, denied: !!answer.denied })

        clear()
        const asked = size()
        const socket = new WebSocket(`${answer.socketUrl}&cols=${asked.cols}&rows=${asked.rows}`)
        this.socket = socket
        socket.onmessage = ({ data }) => {
            const frame = attempt === this.attempt && typeof data === 'string' ? parseRemoteFrame(terminalServerFrameSchema, data) : null
            if (frame?.type === 'output') write(frame.data, () => this.send({ type: 'ack', chars: frame.data.length }, socket))
            if (frame?.type === 'opened') {
                this.retries = 0
                onStatus({ state: 'live', title: frame.title })
                // The window may have been resized while it was opening.
                this.sent = asked
                this.resize(size())
            }
            if (frame?.type === 'exited') {
                this.close()
                onStatus({ state: 'over', reason: frame.reason, exitCode: frame.exitCode })
            }
        }
        socket.onclose = () => {
            if (attempt === this.attempt) this.dropped()
        }
    }

    input(data: string): void {
        for (let at = 0; at < data.length; at += TERMINAL_INPUT_MAX_CHARS) this.send({ type: 'input', data: data.slice(at, at + TERMINAL_INPUT_MAX_CHARS) })
    }

    resize(size: TerminalSize): void {
        if (!this.sent || (size.cols === this.sent.cols && size.rows === this.sent.rows)) return
        if (this.send({ type: 'resize', ...size })) this.sent = size
    }

    close(): void {
        this.attempt += 1
        clearTimeout(this.retry)
        this.socket?.close()
        this.socket = null
        this.sent = null
    }

    private dropped(): void {
        this.socket = null
        const delay = this.deps.kind === 'job' ? JOB_RETRY_MS[this.retries] : undefined
        if (delay === undefined) return this.deps.onStatus({ state: 'dropped' })
        this.retries += 1
        this.deps.onStatus({ state: 'connecting' })
        this.retry = setTimeout(() => void this.open(), delay)
    }

    private send(frame: TerminalClientFrame, socket = this.socket): boolean {
        if (!socket || socket !== this.socket || socket.readyState !== WebSocket.OPEN) return false
        socket.send(JSON.stringify(frame))
        return true
    }
}
