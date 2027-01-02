import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { asksForSudo, isLive, REMOTE_METHOD_CAPABILITY, REMOTE_METHODS, type MacApp, type ReceivedMessage, type RemoteAckFrame, type RemoteCapability, type RemoteFacts, type RemoteMethod, type RemoteRequestFrame, type RemoteScreenEndReason, type TerminalSize } from '@rerun/contracts'
import type { ActivityEntry, AdminCheck, WorkerLink, WorkerLinkState, WorkerLocalSettings, WorkerToMain } from '../shared/remote-worker'
import { ActivityLog } from './activity'
import { RemoteFailure } from './failure'
import { osOf, readFacts } from './facts'
import { ComputerFiles, ensureFolder, type FileScope } from './files'
import { Jobs } from './jobs'
import { randomBytes } from 'node:crypto'
import { LinkConnection } from './link-connection'
import { resolveLoginEnv } from './login-env'
import { McpProcs } from './mcp-procs'
import { runCommand, shellFor, type LoginShell } from './shell'
import { loadPty, Terminals } from './terminals'

// What this build of the worker can do. A capability the person switched off in the app is left out
// of what the computer offers, and refused if the engine asks anyway.
const WORKER_CAPABILITIES: readonly RemoteCapability[] = ['shell', 'files', 'jobs', 'screen', 'mcp', 'admin', 'apps', 'terminal']

export type ComputerWorkerOptions = {
    dataDir: string
    appVersion: string
    // Where node-pty is, null where the app ships none.
    ptyFolder?: string | null
    settings: WorkerLocalSettings
    send: (message: WorkerToMain) => void
    platform?: NodeJS.Platform
    env?: Promise<NodeJS.ProcessEnv>
    fetch?: typeof fetch
    pingIntervalMs?: number
    // The main process, which drives the screen and the Mac apps, and reads on the hub what the owner lent
    // from elsewhere: it answers a `screen.*`, `apps.*` or `admin.*` request or throws a RemoteFailure.
    callMain?: (computerId: string, method: RemoteMethod, params: Record<string, unknown>) => Promise<unknown>
    // Set by the tests only.
    sudoProgram?: string
}

const summarize = (command: string) => (command.length > 300 ? `${command.slice(0, 300)}…` : command)

const refusedOutcome = (err: unknown): ActivityEntry['outcome'] => (err instanceof RemoteFailure && err.code === 'capability_off' ? 'refused' : 'failed')

const sameLent = (a: WorkerLocalSettings, b: WorkerLocalSettings): boolean => JSON.stringify(a.admin ?? {}) === JSON.stringify(b.admin ?? {}) && !a.sudoPassword === !b.sudoPassword

export class ComputerWorker {
    private readonly links = new Map<string, LinkConnection>()
    private readonly running = new Map<string, AbortController>()
    private readonly activity: ActivityLog
    private readonly platform: NodeJS.Platform
    private readonly env: Promise<NodeJS.ProcessEnv>
    private readonly shell: Promise<LoginShell>
    private settings: WorkerLocalSettings
    private facts: Promise<RemoteFacts> | null = null
    private readonly files: ComputerFiles
    private readonly jobs: Jobs
    private readonly mcp: McpProcs
    private readonly terminals: Terminals
    private readonly resendTimers = new Map<string, NodeJS.Timeout>()

    constructor(private readonly options: ComputerWorkerOptions) {
        this.platform = options.platform ?? process.platform
        this.settings = options.settings
        this.env = options.env ?? resolveLoginEnv(this.platform)
        this.shell = this.env.then(env => shellFor(this.platform, env))
        this.activity = new ActivityLog(join(options.dataDir, 'activity.jsonl'))
        this.files = new ComputerFiles(osOf(this.platform), () => this.settings.workDir)
        this.jobs = new Jobs({
            dir: join(options.dataDir, 'jobs'),
            shell: () => this.shell,
            env: () => this.env,
            sudoPassword: (command, computerId) => this.sudoPasswordFor(command, computerId),
            sudoProgram: options.sudoProgram,
            platform: this.platform,
            onFinished: job => this.tellJobFinished(job.computerId, job.id),
            onCountChange: running => this.jobCountChanged(running),
        })
        void this.jobs.load().then(() => this.jobCountChanged(this.jobs.count()))
        this.mcp = new McpProcs({ env: () => this.env, platform: this.platform, tell: (computerId, frame) => this.links.get(computerId)?.send(frame) })
        this.terminals = new Terminals({ pty: loadPty(options.ptyFolder ?? null), env: () => this.env, shell: () => this.shell, jobs: this.jobs, platform: this.platform, tell: (computerId, frame) => this.links.get(computerId)?.send(frame) })
    }

    private jobCountChanged(running: number): void {
        this.options.send({ type: 'busy', runningJobs: running })
        for (const [computerId, connection] of this.links) connection.send({ ...this.status(computerId), runningJobs: running })
    }

    // The end of a job goes to the engine of the link that started it, and again until it says it
    // heard: when the link comes back, and every half minute while it stays quiet.
    private tellJobFinished(computerId: string, jobId: string): void {
        const connection = this.links.get(computerId)
        const job = this.jobs.unacknowledged(computerId).find(item => item.id === jobId)
        if (!connection || !job) return
        connection.send({ type: 'event', event: 'job.finished', job })
        clearTimeout(this.resendTimers.get(jobId))
        const timer = setTimeout(() => this.tellJobFinished(computerId, jobId), 30_000)
        timer.unref()
        this.resendTimers.set(jobId, timer)
    }

    private resendJobs(computerId: string): void {
        void this.jobs.load().then(() => {
            for (const job of this.jobs.unacknowledged(computerId)) this.tellJobFinished(computerId, job.id)
        })
    }

    private acknowledged(computerId: string, ack: RemoteAckFrame): void {
        if (ack.event === 'message.received') {
            this.record({ computerId, author: null, kind: 'app', summary: 'messages.received', outcome: 'ok' })
            return this.options.send({ type: 'message.acknowledged', computerId, messageId: ack.messageId })
        }
        const { jobId } = ack
        clearTimeout(this.resendTimers.get(jobId))
        this.resendTimers.delete(jobId)
        void this.jobs.acknowledge(jobId)
    }

    private lendsAdmin(computerId: string): boolean {
        const lent = this.settings.admin?.[computerId]
        return !!lent && !!this.settings.sudoPassword && isLive(lent.until)
    }

    // The sudo password, for a command that runs sudo and a workspace Admin commands are lent to only.
    private sudoPasswordFor(command: string, computerId: string): string | null {
        return this.lendsAdmin(computerId) && asksForSudo(command) ? (this.settings.sudoPassword ?? null) : null
    }

    // Before each command that runs sudo, whatever the engine believes: the owner may have taken it back
    // from another device, and only the hub knows.
    private async checkSudo(command: string, computerId: string): Promise<void> {
        if (!asksForSudo(command)) return
        const { on, unchecked } = (await this.toMain(computerId, 'admin.sync', {})) as AdminCheck
        if (unchecked) throw new RemoteFailure('capability_off', 'This computer could not reach Rerun to check that its owner still lends Admin commands. The command did not run: try again in a moment.')
        if (!on) throw new RemoteFailure('capability_off', 'Admin commands are off on this computer for this workspace. The command did not run.')
    }

    // The folder the command runs in, once sudo is checked: the person may have paused Rerun meanwhile.
    private async readyToRun(command: string, cwd: string | undefined, link: WorkerLink): Promise<string> {
        const folder = await this.resolveCwd(cwd)
        await this.checkSudo(command, link.computerId)
        if (this.settings.paused) throw new RemoteFailure('paused', 'The person paused Rerun on this computer.')
        return folder
    }

    // What this computer offers one workspace.
    capabilities(computerId: string): RemoteCapability[] {
        return WORKER_CAPABILITIES.filter(capability => {
            if (capability === 'admin') return this.lendsAdmin(computerId)
            return this.settings.capabilities.includes(capability) && (capability !== 'terminal' || this.terminals.available)
        })
    }

    private macApps(): MacApp[] {
        return this.settings.capabilities.includes('apps') ? (this.settings.macApps ?? []) : []
    }

    private status(computerId: string) {
        return { type: 'event' as const, event: 'status' as const, paused: this.settings.paused, capabilities: this.capabilities(computerId), apps: this.macApps() }
    }

    setLinks(links: WorkerLink[]): void {
        const wanted = new Map(links.map(link => [link.computerId, link]))
        for (const [id, connection] of this.links) {
            const next = wanted.get(id)
            if (next && next.token === connection.link.token && next.hubOrigin === connection.link.hubOrigin) continue
            connection.stop()
            this.links.delete(id)
            this.mcp.stopLink(id)
            this.terminals.stopLink(id)
        }
        for (const link of links) {
            if (this.links.has(link.computerId)) continue
            const connection = new LinkConnection(link, {
                hello: () => this.hello(link.computerId),
                handle: (request, from) => this.handle(request, from),
                onState: state => this.linkChanged(state),
                onWelcome: () => this.resendJobs(link.computerId),
                onAck: ack => this.acknowledged(link.computerId, ack),
                fetch: this.options.fetch,
                pingIntervalMs: this.options.pingIntervalMs,
            })
            this.links.set(link.computerId, connection)
            connection.start()
        }
        this.publishState()
    }

    setSettings(settings: WorkerLocalSettings): void {
        const before = this.settings
        this.settings = settings
        if (before.workDir !== settings.workDir) {
            this.facts = null
            for (const connection of this.links.values()) connection.reconnectNow()
            return
        }
        if (before.paused === settings.paused && before.capabilities.join() === settings.capabilities.join() && (before.macApps ?? []).join() === (settings.macApps ?? []).join() && sameLent(before, settings)) return
        for (const [computerId, connection] of this.links) connection.send(this.status(computerId))
        if (settings.paused) {
            for (const controller of this.running.values()) controller.abort()
            void this.jobs.stopAll()
        }
        if (settings.paused || !settings.capabilities.includes('mcp')) this.mcp.stopAll()
        if (settings.paused) this.terminals.stopAll('paused')
        else if (!settings.capabilities.includes('terminal')) this.terminals.stopAll('switched_off')
    }

    shutdown(): void {
        for (const controller of this.running.values()) controller.abort()
        void this.jobs.stopAll()
        this.mcp.stopAll()
        this.terminals.stopAll('disconnected')
        for (const timer of this.resendTimers.values()) clearTimeout(timer)
        for (const connection of this.links.values()) connection.stop()
        this.links.clear()
    }

    states(): WorkerLinkState[] {
        return [...this.links.values()].map(connection => connection.current)
    }

    private linkChanged(state: WorkerLinkState): void {
        if (state.status === 'revoked') this.options.send({ type: 'revoked', computerId: state.computerId })
        if (state.status !== 'online') {
            this.mcp.stopLink(state.computerId)
            this.terminals.stopLink(state.computerId)
        }
        this.publishState()
    }

    private publishState(): void {
        this.options.send({ type: 'state', links: this.states() })
    }

    private async readFactsOnce(): Promise<RemoteFacts> {
        this.facts ??= (async () => {
            const env = await this.env
            return readFacts({ env, workDir: this.settings.workDir, shell: (await this.shell).name, platform: this.platform })
        })()
        return { ...(await this.facts), adminSupported: this.settings.adminSupported === true }
    }

    private async hello(computerId: string) {
        return { appVersion: this.options.appVersion, capabilities: this.capabilities(computerId), facts: await this.readFactsOnce(), paused: this.settings.paused, runningJobs: this.jobs.count(), apps: this.macApps() }
    }

    private record(entry: Omit<ActivityEntry, 'at'>): void {
        const full = { ...entry, at: new Date().toISOString() }
        void this.activity.record(full)
        this.options.send({ type: 'activity', entry: full })
    }

    // A folder the command starts in: the working folder, a path under it, or an absolute one. It must exist.
    private async resolveCwd(cwd: string | undefined): Promise<string> {
        await ensureFolder(this.settings.workDir)
        if (!cwd) return this.settings.workDir
        const expanded = cwd === '~' || cwd.startsWith('~/') || cwd.startsWith('~\\') ? join(homedir(), cwd.slice(1)) : cwd
        const target = isAbsolute(expanded) ? expanded : resolve(this.settings.workDir, expanded)
        const info = await stat(target).catch(() => null)
        if (!info?.isDirectory()) throw new RemoteFailure('not_found', `No folder at ${target} on this computer.`)
        return target
    }

    async handle(request: RemoteRequestFrame, link: WorkerLink): Promise<unknown> {
        if (!Object.hasOwn(REMOTE_METHODS, request.method)) throw new RemoteFailure('unsupported', `This computer does not know ${request.method}. Update Rerun on it.`)
        const method = request.method as RemoteMethod
        const capability = REMOTE_METHOD_CAPABILITY[method]
        if (capability && !this.capabilities(link.computerId).includes(capability)) throw new RemoteFailure('capability_off', `The person switched ${capability} off on this computer.`)
        if (this.settings.paused && method !== 'info' && method !== 'admin.sync') throw new RemoteFailure('paused', 'The person paused Rerun on this computer.')
        const parsed = REMOTE_METHODS[method].params.safeParse(request.params)
        if (!parsed.success) throw new RemoteFailure('invalid', `Invalid ${method} request.`)
        const params = parsed.data as Record<string, unknown>

        if (method === 'info') return { facts: await this.readFactsOnce(), paused: this.settings.paused }
        if (method === 'exec.cancel') {
            const controller = this.running.get(params.execId as string)
            controller?.abort()
            return { cancelled: !!controller }
        }
        if (method === 'exec.run') return this.exec(params as { execId: string; command: string; cwd?: string; timeoutMs: number; author?: string }, link)
        if (method.startsWith('fs.')) return this.file(method, params, link)
        if (method.startsWith('job.')) return this.job(method, params, link)
        if (method.startsWith('screen.')) return this.screen(method, params, link)
        if (method === 'apps.call') return this.app(params as { call: { action: string }; author?: string }, link)
        if (method === 'admin.sync') return { on: ((await this.toMain(link.computerId, method, {})) as AdminCheck).on }
        if (method === 'apps.chats' || method === 'apps.watch') return this.toMain(link.computerId, method, params)
        if (method === 'mcp.send') return this.mcp.send(link.computerId, params.procId as string, params.data as string)
        if (method === 'mcp.stop') return this.mcp.stop(link.computerId, params.procId as string)
        if (method === 'terminal.open') return this.openTerminal(params as TerminalSize & { termId: string; jobId?: string; author?: string }, link)
        if (method === 'terminal.input') return this.terminals.input(link.computerId, params.termId as string, params.data as string)
        if (method === 'terminal.resize') return this.terminals.resize(link.computerId, params.termId as string, params as TerminalSize)
        if (method === 'terminal.ack') return this.terminals.ack(link.computerId, params.termId as string, params.chars as number)
        if (method === 'terminal.close') return this.terminals.close(link.computerId, params.termId as string)
        if (method === 'mcp.start') return this.startMcp(params as { procId: string; command: string; args: string[]; env: Record<string, string>; cwd?: string; author?: string }, link)
        throw new RemoteFailure('unsupported', `This computer does not run ${method} yet. Update Rerun on it.`)
    }

    private async file(method: RemoteMethod, params: Record<string, unknown>, link: WorkerLink): Promise<unknown> {
        const scope: FileScope = { roots: (params.roots as string[] | null) ?? null, sensitiveOk: params.sensitiveOk === true }
        const path = params.path as string
        const record = (summary: string, outcome: ActivityEntry['outcome']) => this.record({ computerId: link.computerId, author: (params.author as string | undefined) ?? null, kind: 'file', summary, outcome })
        try {
            if (method === 'fs.list') return await this.files.list(path, scope)
            if (method === 'fs.stat') return await this.files.stat(path, scope)
            if (method === 'fs.read') {
                const result = await this.files.read(path, params.maxBytes as number, scope)
                record(`Read ${result.path}`, 'ok')
                return result
            }
            if (method === 'fs.write') {
                const result = await this.files.write(path, params.content as string, params.encoding as 'utf8' | 'base64', scope)
                record(`Wrote ${result.path}`, 'ok')
                return result
            }
            if (method === 'fs.pull') {
                const result = await this.files.pull(path, params.offset as number, scope)
                if (result.eof) record(`Copied ${result.path} to the workspace`, 'ok')
                return result
            }
            const result = await this.files.push(params as Parameters<ComputerFiles['push']>[0], scope)
            if (result.done) record(`Received ${result.path}`, 'ok')
            return result
        } catch (err) {
            if (err instanceof RemoteFailure && (err.code === 'sensitive_path' || err.code === 'outside_workdir')) record(`${method} ${path}`, 'refused')
            throw err
        }
    }

    private async screen(method: RemoteMethod, params: Record<string, unknown>, link: WorkerLink): Promise<unknown> {
        const call = this.options.callMain
        if (!call) throw new RemoteFailure('unsupported', 'This computer cannot share its screen.')
        if (method !== 'screen.begin') return call(link.computerId, method, params)
        const coworker = (params.coworker as { name?: string } | undefined)?.name ?? null
        try {
            const result = (await call(link.computerId, method, params)) as { window: { app: string; title: string } }
            this.record({ computerId: link.computerId, author: coworker, kind: 'screen', summary: `Used ${result.window.app}${result.window.title ? ` · ${result.window.title}` : ''}`, outcome: 'ok' })
            return result
        } catch (err) {
            this.record({ computerId: link.computerId, author: coworker, kind: 'screen', summary: 'Asked to use the screen', outcome: 'refused' })
            throw err
        }
    }

    private toMain(computerId: string, method: RemoteMethod, params: Record<string, unknown>): Promise<unknown> {
        const call = this.options.callMain
        if (!call) throw new RemoteFailure('unsupported', method === 'admin.sync' ? 'This computer does not lend Admin commands.' : 'This computer cannot use its apps for a coworker.')
        return call(computerId, method, params)
    }

    private async app(params: { call: { action: string }; author?: string }, link: WorkerLink): Promise<unknown> {
        const base = { computerId: link.computerId, author: params.author ?? null, kind: 'app' as const, summary: params.call.action }
        try {
            const result = await this.toMain(link.computerId, 'apps.call', params)
            this.record({ ...base, outcome: 'ok' })
            return result
        } catch (err) {
            this.record({ ...base, outcome: refusedOutcome(err) })
            throw err
        }
    }

    // Told by the main process again until the engine acknowledges it, so one lost with the socket is not lost.
    messageReceived(computerId: string, message: ReceivedMessage): void {
        this.links.get(computerId)?.send({ type: 'event', event: 'message.received', message })
    }

    // The session ended on this side (the person took the screen back, pressed Stop, locked the Mac):
    // the engine of the link that began it hears why.
    screenEnded(computerId: string, session: string, reason: RemoteScreenEndReason): void {
        this.links.get(computerId)?.send({ type: 'event', event: 'screen.ended', session, reason })
    }

    private async job(method: RemoteMethod, params: Record<string, unknown>, link: WorkerLink): Promise<unknown> {
        await this.jobs.load()
        if (method === 'job.list') return { jobs: this.jobs.list(link.computerId) }
        if (method === 'job.status') return { job: this.jobs.list(link.computerId).find(job => job.id === params.jobId) ?? this.jobs.get(link.computerId, params.jobId as string) }
        if (method === 'job.logs') return this.jobs.logs(link.computerId, params.jobId as string, params.tailBytes as number)
        if (method === 'job.stop') {
            const job = await this.jobs.stop(link.computerId, params.jobId as string)
            this.record({ computerId: link.computerId, author: null, kind: 'job', summary: `Stopped ${summarize(job.command)}`, outcome: 'ok' })
            return { job }
        }
        const command = params.command as string
        const base = { computerId: link.computerId, author: (params.author as string | undefined) ?? null, kind: 'job' as const, summary: summarize(command) }
        try {
            const cwd = await this.readyToRun(command, params.cwd as string | undefined, link)
            const job = await this.jobs.start({ command, cwd, label: params.label as string | undefined, author: params.author as string | undefined, context: params.context as string | undefined }, link.computerId, randomBytes(8).toString('hex'))
            this.record({ ...base, outcome: 'ok' })
            return { job }
        } catch (err) {
            this.record({ ...base, outcome: refusedOutcome(err) })
            throw err
        }
    }

    // The arguments stay out of the activity: the engine resolved the server's secrets into them.
    private async startMcp(params: { procId: string; command: string; args: string[]; env: Record<string, string>; cwd?: string; author?: string }, link: WorkerLink) {
        const base = { computerId: link.computerId, author: params.author ?? null, kind: 'mcp' as const, summary: `MCP server ${summarize(params.command)}` }
        try {
            const cwd = await this.resolveCwd(params.cwd)
            const result = await this.mcp.start(link.computerId, { procId: params.procId, command: params.command, args: params.args, env: params.env, cwd })
            this.record({ ...base, outcome: 'ok' })
            return result
        } catch (err) {
            this.record({ ...base, outcome: 'failed' })
            throw err
        }
    }

    // Only that a shell was opened, and by whom: what the person types in it is theirs.
    private async openTerminal(params: TerminalSize & { termId: string; jobId?: string; author?: string }, link: WorkerLink) {
        await this.jobs.load()
        if (params.jobId) return this.terminals.start(link.computerId, { ...params, cwd: this.settings.workDir })
        const base = { computerId: link.computerId, author: params.author ?? null, kind: 'terminal' as const, summary: 'Opened a terminal' }
        try {
            const result = await this.terminals.start(link.computerId, { ...params, cwd: await this.resolveCwd(undefined) })
            this.record({ ...base, outcome: 'ok' })
            return result
        } catch (err) {
            this.record({ ...base, outcome: 'failed' })
            throw err
        }
    }

    private async exec(params: { execId: string; command: string; cwd?: string; timeoutMs: number; author?: string }, link: WorkerLink) {
        const base = { computerId: link.computerId, author: params.author ?? null, kind: 'command' as const, summary: summarize(params.command) }
        const controller = new AbortController()
        this.running.set(params.execId, controller)
        try {
            const cwd = await this.readyToRun(params.command, params.cwd, link).catch(err => {
                this.record({ ...base, outcome: refusedOutcome(err) })
                throw err
            })
            if (controller.signal.aborted) throw new RemoteFailure('cancelled', 'The command was stopped.')
            const result = await runCommand({ command: params.command, cwd, env: await this.env, shell: await this.shell, timeoutMs: params.timeoutMs, signal: controller.signal, platform: this.platform, sudoPassword: this.sudoPasswordFor(params.command, link.computerId), sudoProgram: this.options.sudoProgram })
            this.record({ ...base, outcome: result.exitCode === 0 ? 'ok' : 'failed' })
            if (controller.signal.aborted) throw new RemoteFailure(this.settings.paused ? 'paused' : 'cancelled', this.settings.paused ? 'The person paused Rerun on this computer: the command was stopped.' : 'The command was stopped.')
            return result
        } catch (err) {
            if (err instanceof RemoteFailure) throw err
            this.record({ ...base, outcome: 'failed' })
            throw new RemoteFailure('internal', `The command could not start: ${(err as Error).message}`)
        } finally {
            this.running.delete(params.execId)
        }
    }
}
