import { spawn } from 'node:child_process'
import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { agyGeminiDir, agyHomeDir, agyStateDir } from '../../config/paths.js'
import { onAgyHomeReplaced, onConnectionDeleting } from '../../connections/connection-hooks.js'
import { logger } from '../../lib/logger.js'
import { bestEffort } from '@rerun/contracts'
import { newId } from '../../lib/ids.js'
import { writeFileAtomic } from '../../lib/atomic-write.js'
import { cliThreadIdsOf, forgetCliThreadsOf } from '../cli-threads.js'
import { agyAcpArgs, agyProcessEnv, ensureAgyInstalled } from '../../runtime/agy-cli.js'
import { AcpConnection, type AcpMcpServer, type AcpPermissionOutcome, type AcpPermissionRequest, type AcpPromptResult, type AcpSession, type AcpSessionMeta, type AcpUpdate, type AcpContentBlock } from './client.js'

// Who a session of Antigravity answers to: a run's model, for as long as its turn lasts.
export type AgySessionListener = {
    onUpdate: (update: AcpUpdate) => void
    onPermission?: (request: AcpPermissionRequest) => Promise<AcpPermissionOutcome>
}

// The agent `agy` runs every session of a process as. Rerun's prompt and tools replace Antigravity's
// own (`excludeDefaultComponents`). `rerun` keeps `read_file`, the one way the model sees an image a
// Rerun tool returned, which Antigravity saves to a file instead of passing it on (measured on 1.5.32).
// It asks a permission to read outside its own folders, the coworker's workspace included, which the
// engine grants: it reads whatever the engine's user can, so only a run that already has the shell
// gets it (`keepsAgyFileReader`). `rerun-readonly` has none of Antigravity's tools: a read-only
// run, a coworker without the shell and every one-shot call read nothing beyond what Rerun's tools give.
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
    'rerun-readonly': ['---', 'name: rerun-readonly', 'description: A coworker of Rerun, with none of the tools of Antigravity.', 'tools: []', 'excludeDefaultComponents: true', '---', '# Rerun', 'Follow the instructions that come after this section.', ''].join('\n'),
}

// The shared process of the one-shot calls stays up this long once its last session is closed: the next call finds it warm.
const IDLE_CLOSE_MS = 5 * 60_000
// `session/new` took 5.4 s cold on a Mac, `initialize` up to 0.7 s (16/12/2026).
const START_TIMEOUT_MS = 90_000

// Sessions open in the same folder, empty: every `session/new` adds its folder to a list the process
// keeps (AG#2302), and an AGENTS.md or GEMINI.md found there would become a second prompt.
const agyWorkDir = (home: string) => resolve(home, 'work')

async function writeAgents(home: string): Promise<void> {
    const dir = resolve(agyGeminiDir(home), 'config', 'agents')
    await mkdir(dir, { recursive: true, mode: 0o700 })
    for (const [name, body] of Object.entries(AGENT_FILES)) await writeFileAtomic(resolve(dir, `${name}.md`), body, { mode: 0o600 })
    await mkdir(agyWorkDir(home), { recursive: true, mode: 0o700 })
}

// Antigravity keeps every session on disk, closed ones included: a database of 400 KB or more each
// (1.5.32), one for every chat thread, one-shot call and model probe. One no thread of Rerun resumes,
// left untouched a day, goes when a process starts; a session in use is written to all along.
const SESSION_KEEP_MS = 24 * 60 * 60_000
const SESSION_DB = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.db$/

export async function pruneAgySessions(home: string, keep: ReadonlySet<string>, now = Date.now()): Promise<void> {
    const state = agyStateDir(home)
    const conversations = resolve(state, 'conversations')
    for (const name of await readdir(conversations).catch(() => [])) {
        const id = SESSION_DB.exec(name)?.[1]
        if (!id || keep.has(id)) continue
        const touched = await stat(resolve(conversations, name)).then(
            info => info.mtimeMs,
            () => now,
        )
        if (now - touched < SESSION_KEEP_MS) continue
        await Promise.all([...['.db', '.db-wal', '.db-shm'].map(suffix => rm(resolve(conversations, `${id}${suffix}`), { force: true })), rm(resolve(state, 'brain', id), { recursive: true, force: true })])
    }
}

const CLIENT_INFO = { name: 'rerun', title: 'Rerun', version: '1.0.0' }

export class AgyHost {
    private connection: AcpConnection | null = null
    private starting: Promise<AcpConnection> | null = null
    // Moves on with every stop: a process still starting from before it is let go once it is up.
    private generation = 0
    // Out of the list of hosts (its connection deleted or signed in again): it starts nothing any more.
    private retired = false
    private readonly listeners = new Map<string, AgySessionListener>()
    private idleTimer: NodeJS.Timeout | null = null

    constructor(
        readonly connectionId: string,
        readonly agent: AgyAgent,
        // Stops as soon as its last session closes, and leaves the list of hosts.
        private readonly onSingleUseDone?: () => void,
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
        bestEffort(pruneAgySessions(this.home, cliThreadIdsOf(this.connectionId)), 'pruning old antigravity sessions', { connection: this.connectionId })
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

    // The host's process, started on its first session and again after it died.
    async acp(): Promise<AcpConnection> {
        if (this.retired) throw new Error('This Google AI connection was removed or signed in again')
        if (this.connection && !this.connection.closed) return this.connection
        const generation = this.generation
        this.starting ??= this.start().then(
            connection => {
                if (generation !== this.generation) {
                    connection.kill()
                    throw new Error('Antigravity was stopped while it started')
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

    async newSession(mcpServers: AcpMcpServer[], meta: AcpSessionMeta, signal?: AbortSignal): Promise<AcpSession> {
        return this.opening(acp => acp.request<AcpSession>('session/new', { cwd: this.workDir, mcpServers, _meta: meta }, signal ?? AbortSignal.timeout(START_TIMEOUT_MS)))
    }

    // Without replaying the history: the process reads it from its own folder.
    async resumeSession(sessionId: string, mcpServers: AcpMcpServer[], meta: AcpSessionMeta, signal?: AbortSignal): Promise<AcpSession> {
        const resumed = await this.opening(acp => acp.request<Omit<AcpSession, 'sessionId'> | null>('session/resume', { sessionId, cwd: this.workDir, mcpServers, _meta: meta }, signal ?? AbortSignal.timeout(START_TIMEOUT_MS)))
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

// A process given a server it already took under that name with another address keeps it for the new
// session as `<name>_<8 hex>` (1.5.32): the model then calls the plain name and is refused ("tool … is
// not enabled for server …"), and a resumed session calls the suffix of the turn before (RER-1363).
// Every run serves its MCP servers on a new port behind a new token, so a run that has any gets a
// process of its own, stopped with its session.
export function agyRunHost(connectionId: string, agent: AgyAgent): AgyHost {
    const key = `${connectionId}:${agent}:${newId()}`
    const host = new AgyHost(connectionId, agent, () => hosts.delete(key))
    hosts.set(key, host)
    return host
}

async function stopAgyHostsOf(connectionId: string): Promise<void> {
    for (const [key, host] of hosts) {
        if (host.connectionId !== connectionId) continue
        host.retire()
        hosts.delete(key)
    }
}

export function stopAllAgyHosts(): void {
    for (const host of hosts.values()) host.retire()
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
