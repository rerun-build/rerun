import { app } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

// The native helper that moves the mouse, types and watches the person (`native/mac/screen-helper.swift`).
// It runs as a child of the app, so macOS asks Rerun, not the helper, for its permissions.

export type HelperWindow = { id: string; pid: number; app: string; title: string; x: number; y: number; width: number; height: number }

export type HelperState = { locked: boolean; displayAsleep: boolean; accessibility: boolean }

type Pending = { resolve: (value: Record<string, unknown>) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }

const REQUEST_TIMEOUT_MS = 15_000
const BINARY = 'rerun-screen-helper'

// Packaged, next to the app's resources; from the sources, where `scripts/build-native.mjs` built it.
export function helperPath(): string {
    return app.isPackaged ? join(process.resourcesPath, BINARY) : join(app.getAppPath(), 'native', 'mac', 'build', BINARY)
}

export const helperAvailable = (): boolean => process.platform === 'darwin' && existsSync(helperPath())

export class ScreenHelper {
    private child: ChildProcessWithoutNullStreams | null = null
    private nextId = 1
    private readonly pending = new Map<number, Pending>()

    constructor(private readonly onHuman: (kind: 'mouse' | 'keyboard') => void) {}

    private start(): ChildProcessWithoutNullStreams {
        if (this.child) return this.child
        const child = spawn(helperPath(), [String(process.pid)], { stdio: ['pipe', 'pipe', 'pipe'] })
        this.child = child
        createInterface({ input: child.stdout }).on('line', line => this.receive(line))
        child.stderr.on('data', chunk => console.warn('[screen-helper]', chunk.toString('utf8').trim()))
        child.once('exit', () => {
            if (this.child === child) this.child = null
            for (const [id, entry] of this.pending) {
                clearTimeout(entry.timer)
                entry.reject(new Error('The screen helper stopped.'))
                this.pending.delete(id)
            }
        })
        child.once('error', err => console.warn('[screen-helper] could not start', err))
        return child
    }

    private receive(line: string): void {
        let message: Record<string, unknown>
        try {
            message = JSON.parse(line) as Record<string, unknown>
        } catch {
            return
        }
        if (message.event === 'human') return this.onHuman(message.kind === 'keyboard' ? 'keyboard' : 'mouse')
        const id = typeof message.id === 'number' ? message.id : null
        const entry = id === null ? undefined : this.pending.get(id)
        if (!entry || id === null) return
        this.pending.delete(id)
        clearTimeout(entry.timer)
        if (message.ok === true) entry.resolve(message)
        else entry.reject(new Error(typeof message.error === 'string' ? message.error : 'The screen helper failed.'))
    }

    request(cmd: string, fields: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
        const child = this.start()
        const id = this.nextId++
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(id)
                reject(new Error(`The screen helper did not answer ${cmd}.`))
            }, REQUEST_TIMEOUT_MS)
            this.pending.set(id, { resolve, reject, timer })
            child.stdin.write(`${JSON.stringify({ id, cmd, ...fields })}\n`)
        })
    }

    async windows(): Promise<HelperWindow[]> {
        return ((await this.request('windows')).windows as HelperWindow[]) ?? []
    }

    async state(): Promise<HelperState> {
        const answer = await this.request('state')
        return { locked: answer.locked === true, displayAsleep: answer.displayAsleep === true, accessibility: answer.accessibility === true }
    }

    stop(): void {
        this.child?.stdin.end()
        this.child = null
    }
}
