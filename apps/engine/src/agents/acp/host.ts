import { spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { agyGeminiDir, agyHomeDir } from '../../config/paths.js'
import { onAgyHomeReplaced } from '../../connections/agy-sign-in.js'
import { onConnectionDeleting } from '../../connections/store.js'
import { logger } from '../../lib/logger.js'
import { forgetCliThreadsOf } from '../cli-threads.js'
import { agyAcpArgs, agyProcessEnv, ensureAgyInstalled } from '../../runtime/agy-cli.js'
import { AcpConnection, type AcpMcpServer, type AcpPermissionOutcome, type AcpPermissionRequest, type AcpPromptResult, type AcpSession, type AcpSessionMeta, type AcpUpdate, type AcpContentBlock } from './client.js'

// Who a session of Antigravity answers to: a run's model, for as long as its turn lasts.
export type AgySessionListener = {
    onUpdate: (update: AcpUpdate) => void
    onPermission?: (request: AcpPermissionRequest) => Promise<AcpPermissionOutcome>
}

// The agent `agy` runs every session of a process as. Rerun's prompt and tools replace Antigravity's
// own (`excludeDefaultComponents`); `read_file` alone stays, the one way the model sees an image a
// Rerun tool returned, which Antigravity saves to a file instead of passing it on (measured on 1.5.32).
// A read-only run (a check-in, a read-only coworker) reads nothing beyond what Rerun's tools give it.
export type AgyAgent = 'rerun' | 'rerun-readonly'

const AGENT_FILES: Record<AgyAgent, string> = {
    rerun: [
        '---',
        'name: rerun',
        'description: A coworker of Rerun.',
        'tools: [read_file]',
        'excludeDefaultComponents: true',
        '---',
        '# Rerun',
        'Follow the instructions that come after this section. When a tool result says it saved an image to a file, open that file with read_file to see it.',
        '',
    ].join('\n'),
    'rerun-readonly': ['---', 'name: rerun-readonly', 'description: A coworker of Rerun, reading only.', 'tools: []', 'excludeDefaultComponents: true', '---', '# Rerun', 'Follow the instructions that come after this section.', ''].join('\n'),
}

// A process stays up this long once its last session is closed: the next message of a chat finds it warm.
const IDLE_CLOSE_MS = 5 * 60_000
// `session/new` took 5.4 s cold on a Mac, `initialize` up to 0.7 s (16/12/2026).
const START_TIMEOUT_MS = 90_000

// Sessions open in the same folder, empty: every `session/new` adds its folder to a list the process
// keeps (AG#2302), and an AGENTS.md or GEMINI.md found there would become a second prompt.
export const agyWorkDir = (home: string) => resolve(home, 'work')

async function writeAgents(home: string): Promise<void> {
    const dir = resolve(agyGeminiDir(home), 'config', 'agents')
    await mkdir(dir, { recursive: true, mode: 0o700 })
    for (const [name, body] of Object.entries(AGENT_FILES)) await writeFile(resolve(dir, `${name}.md`), body, { encoding: 'utf8', mode: 0o600 })
    await mkdir(agyWorkDir(home), { recursive: true, mode: 0o700 })
}

const CLIENT_INFO = { name: 'rerun', title: 'Rerun', version: '1.0.0' }

export class AgyHost {
    private connection: AcpConnection | null = null
    private starting: Promise<AcpConnection> | null = null
    private readonly listeners = new Map<string, AgySessionListener>()
    private idleTimer: NodeJS.Timeout | null = null

    constructor(
        readonly connectionId: string,
        readonly agent: AgyAgent,
    ) {}

    get home(): string {
        return agyHomeDir(this.connectionId)
    }

    get workDir(): string {
        return agyWorkDir(this.home)
    }

    private async start(): Promise<AcpConnection> {
        const bin = await ensureAgyInstalled()
        await writeAgents(this.home)
        const child = spawn(bin, agyAcpArgs(this.home, ['--agent', this.agent]), { cwd: this.workDir, env: agyProcessEnv(this.home), stdio: ['pipe', 'pipe', 'pipe'] })
        let stderr = ''
        child.stderr?.on('data', (chunk: Buffer) => {
            stderr = (stderr + chunk.toString('utf8')).slice(-4000)
        })
        const connection = new AcpConnection(child, {
            onUpdate: (sessionId, update) => this.listeners.get(sessionId)?.onUpdate(update),
            onPermission: async request => {
                const listener = this.listeners.get(request.sessionId)
                return listener?.onPermission ? listener.onPermission(request) : { outcome: { outcome: 'cancelled' } }
            },
        })
        child.on('exit', (code, signal) => {
            if (this.connection === connection) this.connection = null
            if (code !== 0 && signal !== 'SIGTERM') logger.warn({ connection: this.connectionId, code, signal, stderr: stderr.slice(-1000) }, 'antigravity process ended')
        })
        const timeout = AbortSignal.timeout(START_TIMEOUT_MS)
        try {
            await connection.request('initialize', { protocolVersion: 1, clientInfo: CLIENT_INFO, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }, timeout)
        } catch (error) {
            connection.kill()
            throw error
        }
        return connection
    }

    // One process per connection and agent, started on the first session and again after it died.
    async acp(): Promise<AcpConnection> {
        if (this.connection && !this.connection.closed) return this.connection
        this.starting ??= this.start().then(
            connection => {
                this.connection = connection
                this.starting = null
                return connection
            },
            error => {
                this.starting = null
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
        if (this.listeners.size > 0 || this.idleTimer) return
        this.idleTimer = setTimeout(() => {
            this.idleTimer = null
            if (this.listeners.size === 0) this.stop()
        }, IDLE_CLOSE_MS)
        this.idleTimer.unref()
    }

    async newSession(mcpServers: AcpMcpServer[], meta: AcpSessionMeta, signal?: AbortSignal): Promise<AcpSession> {
        this.hold()
        const acp = await this.acp()
        return acp.request<AcpSession>('session/new', { cwd: this.workDir, mcpServers, _meta: meta }, signal ?? AbortSignal.timeout(START_TIMEOUT_MS))
    }

    // Without replaying the history: the process reads it from its own folder.
    async resumeSession(sessionId: string, mcpServers: AcpMcpServer[], meta: AcpSessionMeta, signal?: AbortSignal): Promise<AcpSession> {
        this.hold()
        const acp = await this.acp()
        const resumed = await acp.request<Omit<AcpSession, 'sessionId'> | null>('session/resume', { sessionId, cwd: this.workDir, mcpServers, _meta: meta }, signal ?? AbortSignal.timeout(START_TIMEOUT_MS))
        return { ...(resumed ?? {}), sessionId }
    }

    listen(sessionId: string, listener: AgySessionListener): void {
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

    stop(): void {
        this.hold()
        this.listeners.clear()
        this.connection?.kill()
        this.connection = null
    }
}

const hosts = new Map<string, AgyHost>()

export function agyHost(connectionId: string, agent: AgyAgent): AgyHost {
    const key = `${connectionId}:${agent}`
    let host = hosts.get(key)
    if (!host) {
        host = new AgyHost(connectionId, agent)
        hosts.set(key, host)
    }
    return host
}

export async function stopAgyHostsOf(connectionId: string): Promise<void> {
    for (const [key, host] of hosts) {
        if (host.connectionId !== connectionId) continue
        host.stop()
        hosts.delete(key)
    }
}

export function stopAllAgyHosts(): void {
    for (const host of hosts.values()) host.stop()
    hosts.clear()
}

// A deleted connection, or one signed in again on a new folder, lets its processes go first, and its
// sessions with them: none of them can be resumed any more.
async function releaseConnection(connectionId: string): Promise<void> {
    await stopAgyHostsOf(connectionId)
    forgetCliThreadsOf(connectionId)
}

onConnectionDeleting(releaseConnection)
onAgyHomeReplaced(releaseConnection)
