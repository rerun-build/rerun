import { spawn } from 'node:child_process'
import { bestEffort } from '@rerun/contracts'
import { onCliHomeReplaced, onConnectionDeleting } from '../../connections/connection-hooks.js'
import { newId } from '../../lib/ids.js'
import { logger } from '../../lib/logger.js'
import { cliThreadIdsOf, forgetCliThreadsOf } from '../cli-threads.js'
import { AcpConnection, type AcpContentBlock, type AcpMcpServer, type AcpPermissionOutcome, type AcpPermissionRequest, type AcpPromptResult, type AcpSession, type AcpUpdate } from './client.js'

// Who a session of a vendor CLI answers to: a run's model, for as long as its turn lasts.
export type AcpSessionListener = {
    onUpdate: (update: AcpUpdate) => void
    onPermission?: (request: AcpPermissionRequest) => Promise<AcpPermissionOutcome>
}

// What tells one vendor CLI run over ACP from another (Antigravity, Kimi Code): its binary, its folder
// per connection, what it needs on disk before it starts, and the sessions it leaves there.
export type AcpCliSpec<Agent extends string> = {
    // How a log line and an error name the CLI.
    label: string
    home: (connectionId: string) => string
    // Sessions open in this folder, empty: a project file found in it would become a second prompt.
    workDir: (home: string) => string
    ensureInstalled: () => Promise<string>
    args: (home: string, agent: Agent) => string[]
    env: (home: string) => NodeJS.ProcessEnv
    // Written before every start: the agent files, the settings the CLI reads at start.
    prepare: (home: string) => Promise<void>
    // The sessions no thread of Rerun resumes any more, removed when a process starts.
    prune: (home: string, keep: ReadonlySet<string>) => Promise<void>
    // The same, asked of the process itself once it is up, for a CLI whose folder Rerun does not read.
    pruneOverAcp?: (acp: AcpConnection, keep: ReadonlySet<string>) => Promise<void>
    // Said by a host whose connection was removed or signed in again.
    retiredMessage: string
}

// A shared process stays up this long once its last session is closed: the next message of a chat finds it warm.
const IDLE_CLOSE_MS = 5 * 60_000
// `session/new` took 5.4 s cold on a Mac, `initialize` up to 0.7 s (Antigravity, 16/12/2026).
const START_TIMEOUT_MS = 90_000

const CLIENT_INFO = { name: 'rerun', title: 'Rerun', version: '1.0.0' }

export class AcpHost<Agent extends string> {
    private connection: AcpConnection | null = null
    private starting: Promise<AcpConnection> | null = null
    // Moves on with every stop: a process still starting from before it is let go once it is up.
    private generation = 0
    // Out of the list of hosts (its connection deleted or signed in again): it starts nothing any more.
    private retired = false
    private readonly listeners = new Map<string, AcpSessionListener>()
    private idleTimer: NodeJS.Timeout | null = null

    constructor(
        private readonly spec: AcpCliSpec<Agent>,
        readonly connectionId: string,
        readonly agent: Agent,
        // Stops as soon as its last session closes, and leaves the list of hosts.
        private readonly onSingleUseDone?: () => void,
    ) {}

    get home(): string {
        return this.spec.home(this.connectionId)
    }

    get workDir(): string {
        return this.spec.workDir(this.home)
    }

    private async start(): Promise<AcpConnection> {
        const bin = await this.spec.ensureInstalled()
        await this.spec.prepare(this.home)
        bestEffort(this.spec.prune(this.home, cliThreadIdsOf(this.connectionId)), `pruning old ${this.spec.label} sessions`, { connection: this.connectionId })
        const child = spawn(bin, this.spec.args(this.home, this.agent), { cwd: this.workDir, env: this.spec.env(this.home), stdio: ['pipe', 'pipe', 'pipe'] })
        let stderr = ''
        child.stderr?.on('data', (chunk: Buffer) => {
            stderr = (stderr + chunk.toString('utf8')).slice(-4000)
        })
        const connection = new AcpConnection(
            child,
            {
                onUpdate: (sessionId, update) => this.listeners.get(sessionId)?.onUpdate(update),
                onPermission: async request => {
                    const listener = this.listeners.get(request.sessionId)
                    return listener?.onPermission ? listener.onPermission(request) : { outcome: { outcome: 'cancelled' } }
                },
            },
            this.spec.label,
        )
        child.on('exit', (code, signal) => {
            if (this.connection === connection) this.connection = null
            if (code !== 0 && signal !== 'SIGTERM') logger.warn({ connection: this.connectionId, cli: this.spec.label, code, signal, stderr: stderr.slice(-1000) }, 'ACP CLI process ended')
        })
        const timeout = AbortSignal.timeout(START_TIMEOUT_MS)
        try {
            await connection.request('initialize', { protocolVersion: 1, clientInfo: CLIENT_INFO, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }, timeout)
        } catch (error) {
            connection.kill()
            throw error
        }
        if (this.spec.pruneOverAcp) bestEffort(this.spec.pruneOverAcp(connection, cliThreadIdsOf(this.connectionId)), `pruning old ${this.spec.label} sessions`, { connection: this.connectionId })
        return connection
    }

    // The host's process, started on its first session and again after it died.
    async acp(): Promise<AcpConnection> {
        if (this.retired) throw new Error(this.spec.retiredMessage)
        if (this.connection && !this.connection.closed) return this.connection
        const generation = this.generation
        this.starting ??= this.start().then(
            connection => {
                if (generation !== this.generation) {
                    connection.kill()
                    throw new Error(`${this.spec.label} was stopped while it started`)
                }
                this.connection = connection
                this.starting = null
                return connection
            },
            error => {
                if (generation === this.generation) this.starting = null
                throw error
            },
        )
        return this.starting
    }

    private hold(): void {
        if (this.idleTimer) clearTimeout(this.idleTimer)
        this.idleTimer = null
    }

    private releaseWhenIdle(): void {
        if (this.listeners.size > 0) return
        if (this.onSingleUseDone) {
            this.stop()
            this.onSingleUseDone()
            return
        }
        if (this.idleTimer) return
        this.idleTimer = setTimeout(() => {
            this.idleTimer = null
            if (this.listeners.size === 0) this.stop()
        }, IDLE_CLOSE_MS)
        this.idleTimer.unref()
    }

    // Held while it opens; a session that never opened lets the process go idle again. A run's own
    // process waits for its run to let it go (`release`): a session gone is opened anew in it.
    private async opening<T>(open: (acp: AcpConnection) => Promise<T>): Promise<T> {
        this.hold()
        try {
            return await open(await this.acp())
        } catch (error) {
            if (!this.onSingleUseDone) this.releaseWhenIdle()
            throw error
        }
    }

    release(): void {
        this.releaseWhenIdle()
    }

    async newSession(mcpServers: AcpMcpServer[], meta?: object, signal?: AbortSignal): Promise<AcpSession> {
        return this.opening(acp => acp.request<AcpSession>('session/new', { cwd: this.workDir, mcpServers, ...(meta ? { _meta: meta } : {}) }, signal ?? AbortSignal.timeout(START_TIMEOUT_MS)))
    }

    // Without replaying the history: the process reads it from its own folder.
    async resumeSession(sessionId: string, mcpServers: AcpMcpServer[], meta?: object, signal?: AbortSignal): Promise<AcpSession> {
        const resumed = await this.opening(acp => acp.request<Omit<AcpSession, 'sessionId'> | null>('session/resume', { sessionId, cwd: this.workDir, mcpServers, ...(meta ? { _meta: meta } : {}) }, signal ?? AbortSignal.timeout(START_TIMEOUT_MS)))
        return { ...(resumed ?? {}), sessionId }
    }

    listen(sessionId: string, listener: AcpSessionListener): void {
        this.hold()
        this.listeners.set(sessionId, listener)
    }

    async setConfig(sessionId: string, configId: string, value: string): Promise<void> {
        await (await this.acp()).request('session/set_config_option', { sessionId, configId, value }, AbortSignal.timeout(30_000))
    }

    async prompt(sessionId: string, prompt: AcpContentBlock[]): Promise<AcpPromptResult> {
        return (await this.acp()).request<AcpPromptResult>('session/prompt', { sessionId, prompt })
    }

    cancel(sessionId: string): void {
        this.connection?.notify('session/cancel', { sessionId })
    }

    // The conversation stays on disk for a later `session/resume`.
    async closeSession(sessionId: string): Promise<void> {
        this.listeners.delete(sessionId)
        if (this.connection && !this.connection.closed) await this.connection.request('session/close', { sessionId }, AbortSignal.timeout(10_000)).catch(() => {})
        this.releaseWhenIdle()
    }

    // Gone from the CLI's folder too: nothing picks it up again (a one-shot call, a model probe).
    async deleteSession(sessionId: string): Promise<void> {
        this.listeners.delete(sessionId)
        if (this.connection && !this.connection.closed) await this.connection.request('session/delete', { sessionId }, AbortSignal.timeout(10_000)).catch(() => {})
        this.releaseWhenIdle()
    }

    stop(): void {
        this.hold()
        this.generation++
        this.starting = null
        this.listeners.clear()
        this.connection?.kill()
        this.connection = null
    }

    retire(): void {
        this.retired = true
        this.stop()
    }
}

const hosts = new Map<string, AcpHost<string>>()

export function acpHost<Agent extends string>(spec: AcpCliSpec<Agent>, connectionId: string, agent: Agent): AcpHost<Agent> {
    const key = `${spec.label}:${connectionId}:${agent}`
    let host = hosts.get(key) as AcpHost<Agent> | undefined
    if (!host) {
        host = new AcpHost(spec, connectionId, agent)
        hosts.set(key, host as unknown as AcpHost<string>)
    }
    return host
}

// A process of its own for one run, stopped with its session (`agyRunHost`).
export function acpRunHost<Agent extends string>(spec: AcpCliSpec<Agent>, connectionId: string, agent: Agent): AcpHost<Agent> {
    const key = `${spec.label}:${connectionId}:${agent}:${newId()}`
    const host = new AcpHost(spec, connectionId, agent, () => hosts.delete(key))
    hosts.set(key, host as unknown as AcpHost<string>)
    return host
}

async function stopHostsOf(connectionId: string): Promise<void> {
    for (const [key, host] of hosts) {
        if (host.connectionId !== connectionId) continue
        host.retire()
        hosts.delete(key)
    }
}

export function stopAllAcpHosts(): void {
    for (const host of hosts.values()) host.retire()
    hosts.clear()
}

// A deleted connection, or one signed in again on a new folder, lets its processes go first, and its
// sessions with them: none of them can be resumed any more.
async function releaseConnection(connectionId: string): Promise<void> {
    await stopHostsOf(connectionId)
    forgetCliThreadsOf(connectionId)
}

onConnectionDeleting(releaseConnection)
onCliHomeReplaced(releaseConnection)
