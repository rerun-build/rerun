import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'

// A native helper of the app (`native/mac/*.swift`, `native/win`), started on first use as a child of
// the app, so macOS asks Rerun, not the helper, for its permissions. Both speak JSON lines: a request
// `{"id":1,"cmd":"…"}` gets `{"id":1,"ok":true,…}` or `{"id":1,"ok":false,"error":"…"}`, and a line
// with `event` comes on its own.

type Pending = { resolve: (value: Record<string, unknown>) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }

export type NativeHelperOptions = {
    path: () => string
    name: string
    onEvent?: (message: Record<string, unknown>) => void
    onExit?: () => void
    timeoutMs?: number
}

const DEFAULT_TIMEOUT_MS = 15_000

export class NativeHelper {
    private child: ChildProcessWithoutNullStreams | null = null
    private nextId = 1
    private readonly pending = new Map<number, Pending>()

    constructor(private readonly options: NativeHelperOptions) {}

    private start(): ChildProcessWithoutNullStreams {
        if (this.child) return this.child
        const name = this.options.name
        const child = spawn(this.options.path(), [String(process.pid)], { stdio: ['pipe', 'pipe', 'pipe'] })
        this.child = child
        createInterface({ input: child.stdout }).on('line', line => this.receive(line))
        child.stderr.on('data', chunk => console.warn(`[${name}]`, chunk.toString('utf8').trim()))
        child.once('exit', () => {
            if (this.child === child) this.child = null
            for (const [id, entry] of this.pending) {
                clearTimeout(entry.timer)
                entry.reject(new Error(`The ${name} stopped.`))
                this.pending.delete(id)
            }
            this.options.onExit?.()
        })
        child.once('error', err => console.warn(`[${name}] could not start`, err))
        return child
    }

    private receive(line: string): void {
        let message: Record<string, unknown>
        try {
            message = JSON.parse(line) as Record<string, unknown>
        } catch {
            return
        }
        if (typeof message.event === 'string') return this.options.onEvent?.(message)
        const id = typeof message.id === 'number' ? message.id : null
        const entry = id === null ? undefined : this.pending.get(id)
        if (!entry || id === null) return
        this.pending.delete(id)
        clearTimeout(entry.timer)
        if (message.ok === true) entry.resolve(message)
        else entry.reject(new Error(typeof message.error === 'string' ? message.error : `The ${this.options.name} failed.`))
    }

    request(cmd: string, fields: Record<string, unknown> = {}, timeoutMs = this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS): Promise<Record<string, unknown>> {
        const child = this.start()
        const id = this.nextId++
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(id)
                reject(new Error(`The ${this.options.name} did not answer ${cmd}.`))
            }, timeoutMs)
            this.pending.set(id, { resolve, reject, timer })
            child.stdin.write(`${JSON.stringify({ ...fields, id, cmd })}\n`)
        })
    }

    stop(): void {
        this.child?.stdin.end()
        this.child = null
    }
}
