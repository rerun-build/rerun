import { createRequire } from 'node:module'
import { join } from 'node:path'
import { MAX_TERMINALS, servePty, TerminalStream, type Pty, type PtyModule, type RemoteEventFrame, type TerminalExitReason, type TerminalHandle, type TerminalSize } from '@rerun/contracts'
import { RemoteFailure } from './failure'
import type { Jobs } from './jobs'
import { killPid } from './process-tree'
import type { LoginShell } from './shell'

// node-pty ships next to the app, not in it (scripts/build-native.mjs): its binary and its helper are
// programs the system loads from the disk. Null where this build carries none for the computer.
export function loadPty(folder: string | null): PtyModule | null {
    if (!folder) return null
    try {
        return createRequire(import.meta.url)(join(folder, 'lib', 'index.js')) as PtyModule
    } catch (err) {
        console.error('[terminals] node-pty did not load', err)
        return null
    }
}

type Terminal = { computerId: string; handle: TerminalHandle | null; reason: TerminalExitReason }

type TerminalsDeps = {
    pty: PtyModule | null
    env: () => Promise<NodeJS.ProcessEnv>
    shell: () => Promise<LoginShell>
    jobs: Jobs
    tell: (computerId: string, frame: RemoteEventFrame) => void
    platform: NodeJS.Platform
}

// On Windows the shell's pid is only known once its console is there.
function killWindowsShell(pty: Pty, triesLeft = 50): void {
    if (pty.pid > 0) killPid(pty.pid, 'win32')
    else if (triesLeft > 0) setTimeout(killWindowsShell, 100, pty, triesLeft - 1)
}

// An app opened from the Dock has no locale, and a shell without one breaks every accent.
function terminalEnv(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): NodeJS.ProcessEnv {
    const locale = platform === 'win32' || env.LANG || env.LC_ALL ? {} : { LANG: platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8' }
    return { ...env, ...locale, COLORTERM: 'truecolor' }
}

// The terminals people opened on this computer from the chat. None outlives its link, the pause or
// the switch that allows them.
export class Terminals {
    private readonly open = new Map<string, Terminal>()

    constructor(private readonly deps: TerminalsDeps) {}

    get available(): boolean {
        return this.deps.pty !== null
    }

    async start(computerId: string, { termId, cwd, jobId, cols, rows }: TerminalSize & { termId: string; cwd: string; jobId?: string }): Promise<{ title: string }> {
        if (this.open.has(termId)) throw new RemoteFailure('invalid', `A terminal ${termId} is already open on this computer.`)
        if (this.open.size >= MAX_TERMINALS) throw new RemoteFailure('busy', `This computer already has ${MAX_TERMINALS} terminals open.`)
        const terminal: Terminal = { computerId, handle: null, reason: 'ended' }
        this.open.set(termId, terminal)
        try {
            return jobId ? await this.watch(termId, terminal, jobId) : await this.shell(termId, terminal, cwd, { cols, rows })
        } catch (err) {
            this.forget(termId, terminal)
            throw err
        }
    }

    private async shell(termId: string, terminal: Terminal, cwd: string, size: TerminalSize): Promise<{ title: string }> {
        const { pty, platform } = this.deps
        if (!pty) throw new RemoteFailure('unsupported', 'This computer cannot open a terminal.')
        const [env, shell] = await Promise.all([this.deps.env(), this.deps.shell()])
        this.stillWanted(termId, terminal)
        const child = pty.spawn(shell.program, shell.interactive, { ...size, name: 'xterm-256color', cwd, env: terminalEnv(env, platform) })
        terminal.handle = servePty(child, {
            output: data => this.output(termId, terminal, data),
            exited: exitCode => this.exited(termId, terminal, exitCode),
            kill: platform === 'win32' ? () => killWindowsShell(child) : undefined,
        })
        return { title: shell.name }
    }

    private async watch(termId: string, terminal: Terminal, jobId: string): Promise<{ title: string }> {
        const { jobs } = this.deps
        const job = jobs.get(terminal.computerId, jobId)
        const stream = new TerminalStream(data => this.output(termId, terminal, data))
        const unfollow = await jobs.follow(terminal.computerId, jobId, {
            output: text => stream.push(text),
            ended: exitCode => {
                stream.flush()
                this.exited(termId, terminal, exitCode)
            },
        })
        const handle: TerminalHandle = {
            input: () => false,
            resize: () => {},
            ack: chars => stream.ack(chars),
            end: () => {
                unfollow()
                this.exited(termId, terminal, null)
            },
        }
        if (this.open.get(termId) === terminal) terminal.handle = handle
        else unfollow()
        return { title: job.label || job.command }
    }

    // The link dropped, or the switch went off, while the shell was getting ready.
    private stillWanted(termId: string, terminal: Terminal): void {
        if (this.open.get(termId) !== terminal) throw new RemoteFailure('cancelled', 'The terminal was closed before it opened.')
    }

    input(computerId: string, termId: string, data: string): { written: boolean } {
        return { written: this.find(computerId, termId)?.input(data) ?? false }
    }

    resize(computerId: string, termId: string, size: TerminalSize): { resized: boolean } {
        const handle = this.find(computerId, termId)
        handle?.resize(size)
        return { resized: !!handle }
    }

    ack(computerId: string, termId: string, chars: number): { acked: boolean } {
        const handle = this.find(computerId, termId)
        handle?.ack(chars)
        return { acked: !!handle }
    }

    close(computerId: string, termId: string): { closed: boolean } {
        const terminal = this.open.get(termId)
        if (!terminal || terminal.computerId !== computerId) return { closed: false }
        this.end(termId, terminal, 'ended')
        return { closed: true }
    }

    stopLink(computerId: string): void {
        for (const [termId, terminal] of this.open) if (terminal.computerId === computerId) this.end(termId, terminal, 'disconnected')
    }

    stopAll(reason: TerminalExitReason): void {
        for (const [termId, terminal] of this.open) this.end(termId, terminal, reason)
    }

    private find(computerId: string, termId: string): TerminalHandle | null {
        const terminal = this.open.get(termId)
        return terminal?.computerId === computerId ? terminal.handle : null
    }

    private end(termId: string, terminal: Terminal, reason: TerminalExitReason): void {
        terminal.reason = reason
        if (terminal.handle) terminal.handle.end()
        else this.forget(termId, terminal)
    }

    private forget(termId: string, terminal: Terminal): void {
        if (this.open.get(termId) === terminal) this.open.delete(termId)
    }

    private output(termId: string, terminal: Terminal, data: string): void {
        this.deps.tell(terminal.computerId, { type: 'event', event: 'terminal.output', termId, data })
    }

    private exited(termId: string, terminal: Terminal, exitCode: number | null): void {
        if (this.open.get(termId) !== terminal) return
        this.open.delete(termId)
        this.deps.tell(terminal.computerId, { type: 'event', event: 'terminal.exited', termId, exitCode, reason: terminal.reason })
    }
}
