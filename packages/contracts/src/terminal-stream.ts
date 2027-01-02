import type { TerminalSize } from './remote-terminal.js'

const CHUNK_CHARS = 64 * 1024
// Sent and not read yet: past the first the source waits, under the second it goes on.
const HIGH_WATER_CHARS = 512 * 1024
const LOW_WATER_CHARS = 128 * 1024
// A job never waits for who watches it: this much of its latest output is kept for them instead.
const KEPT_CHARS = 200_000
const DROPPED_NOTE = '\n[… output dropped …]\n'
const KILL_GRACE_MS = 3_000

// What prints faster than the other end reads is held back, so a command that prints without end
// fills neither the socket nor the memory. `hold` pauses the source; without it, the middle goes.
export class TerminalStream {
    private unread = 0
    private held = false
    private waiting = ''
    private dropped = false

    constructor(
        private readonly send: (data: string) => void,
        private readonly hold?: { pause: () => void; resume: () => void },
    ) {}

    push(data: string): void {
        if (!this.hold && this.unread >= HIGH_WATER_CHARS) {
            this.waiting += data
            if (this.waiting.length > KEPT_CHARS) {
                this.waiting = this.waiting.slice(-KEPT_CHARS)
                this.dropped = true
            }
            return
        }
        for (let at = 0; at < data.length; at += CHUNK_CHARS) this.send(data.slice(at, at + CHUNK_CHARS))
        this.unread += data.length
        if (this.hold && !this.held && this.unread >= HIGH_WATER_CHARS) {
            this.held = true
            this.hold.pause()
        }
    }

    ack(chars: number): void {
        this.unread = Math.max(0, this.unread - chars)
        if (this.unread > LOW_WATER_CHARS) return
        if (this.held) {
            this.held = false
            this.hold?.resume()
        }
        this.flush()
    }

    // The last words of a job are sent whatever was read.
    flush(): void {
        if (!this.waiting) return
        const data = `${this.dropped ? DROPPED_NOTE : ''}${this.waiting}`
        this.waiting = ''
        this.dropped = false
        this.unread = 0
        this.push(data)
    }
}

// The part of node-pty's terminal used here: each side loads the module its own way.
export type Pty = {
    readonly pid: number
    onData(listener: (data: string) => void): unknown
    onExit(listener: (exit: { exitCode: number }) => void): unknown
    write(data: string): void
    resize(cols: number, rows: number): void
    pause(): void
    resume(): void
    kill(signal?: string): void
}

export type PtyModule = { spawn: (file: string, args: string[], options: TerminalSize & { name: string; cwd: string; env: Record<string, string | undefined> }) => Pty }

// A terminal as whoever serves it holds it: a shell, or a job only watched.
export type TerminalHandle = {
    input(data: string): boolean
    resize(size: TerminalSize): void
    ack(chars: number): void
    end(): void
}

type ServedPty = {
    output: (data: string) => void
    exited: (exitCode: number | null) => void
    // How the shell is ended where signals do not exist.
    kill?: () => void
}

export function servePty(pty: Pty, { output, exited, kill }: ServedPty): TerminalHandle {
    const stream = new TerminalStream(output, { pause: () => pty.pause(), resume: () => pty.resume() })
    let over = false
    let ending = false
    let hardKill: ReturnType<typeof setTimeout> | undefined
    pty.onData(data => stream.push(data))
    pty.onExit(({ exitCode }) => {
        over = true
        clearTimeout(hardKill)
        exited(ending ? null : exitCode)
    })
    return {
        input(data) {
            if (over || ending) return false
            pty.write(data)
            return true
        },
        resize({ cols, rows }) {
            if (!over && !ending) pty.resize(cols, rows)
        },
        ack: chars => stream.ack(chars),
        end() {
            if (over || ending) return
            ending = true
            // A paused terminal never reads its own end.
            pty.resume()
            if (kill) return kill()
            pty.kill('SIGHUP')
            hardKill = setTimeout(() => pty.kill('SIGKILL'), KILL_GRACE_MS)
        },
    }
}
