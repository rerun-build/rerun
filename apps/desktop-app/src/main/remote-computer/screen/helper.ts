import { app } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { DoubleTapKey } from '@rerun/contracts'

// The native helper that moves the mouse, types and watches the person: `native/mac/screen-helper.swift`
// on a Mac, the Rust crate `native/win` on Windows, both speaking the same JSON lines. It runs as a child
// of the app, so macOS asks Rerun, not the helper, for its permissions. On Windows its points are
// physical pixels, and `elevated` marks a window run as administrator, which it cannot drive.

export type HelperWindow = { id: string; pid: number; app: string; title: string; x: number; y: number; width: number; height: number; elevated?: boolean }

export type HelperState = { locked: boolean; displayAsleep: boolean; accessibility: boolean }

// `key`: Ctrl went down or up, or another key was pressed, while `watchKeys` is on (the double Ctrl of
// Quick ask). `exit`: the helper stopped, asked to or not.
type HelperEvents = { onHuman?: (kind: 'mouse' | 'keyboard') => void; onKey?: (kind: DoubleTapKey) => void; onExit?: () => void }

const KEY_KINDS: readonly DoubleTapKey[] = ['down', 'up', 'other']

type Pending = { resolve: (value: Record<string, unknown>) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }

const REQUEST_TIMEOUT_MS = 15_000
const BINARY = process.platform === 'win32' ? 'rerun-screen-helper.exe' : 'rerun-screen-helper'

// Packaged, next to the app's resources; from the sources, where `scripts/build-native.mjs` built it.
export function helperPath(): string {
    if (app.isPackaged) return join(process.resourcesPath, BINARY)
    if (process.platform === 'win32') return join(app.getAppPath(), 'native', 'win', 'build', process.arch === 'arm64' ? 'arm64' : 'x64', BINARY)
    return join(app.getAppPath(), 'native', 'mac', 'build', BINARY)
}

export const helperAvailable = (): boolean => (process.platform === 'darwin' || process.platform === 'win32') && existsSync(helperPath())

export class ScreenHelper {
    private child: ChildProcessWithoutNullStreams | null = null
    private nextId = 1
    private readonly pending = new Map<number, Pending>()

    constructor(private readonly events: HelperEvents) {}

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
            this.events.onExit?.()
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
        if (message.event === 'human') return this.events.onHuman?.(message.kind === 'keyboard' ? 'keyboard' : 'mouse')
        if (message.event === 'key') {
            const kind = KEY_KINDS.find(known => known === message.kind)
            if (kind) this.events.onKey?.(kind)
            return
        }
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
            child.stdin.write(`${JSON.stringify({ ...fields, id, cmd })}\n`)
        })
    }

    async windows(): Promise<HelperWindow[]> {
        return ((await this.request('windows')).windows as HelperWindow[]) ?? []
    }

    async state(): Promise<HelperState> {
        const answer = await this.request('state')
        return { locked: answer.locked === true, displayAsleep: answer.displayAsleep === true, accessibility: answer.accessibility === true }
    }

    // Each screen and the notch at its top, as `notch-island-placement` reads them.
    async screens(): Promise<unknown> {
        return (await this.request('screens')).screens
    }

    stop(): void {
        this.child?.stdin.end()
        this.child = null
    }
}
