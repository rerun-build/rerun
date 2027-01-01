import { logger } from '../../lib/logger.js'
import { activeWorkCgroup, type WorkCgroup } from './cgroups.js'
import { environVar, procSource, SAMPLE_INTERVAL_MS, type ProcSource } from './monitor.js'
import { joinScope, leftScopeOf, moveOutOfEngine, scriptUnitsAvailable, stopScope } from './script-units.js'
import { rememberLeftCommands } from './stopped-commands.js'

// A coworker's `nohup python3 crawl.py &` outlives the turn that started it, but not the engine: on a
// restart systemd stops the whole cgroup of the service, and an update restarts it as soon as no run is
// in flight (RER-780). So a minute after it started it is moved beside the engine, where a restart leaves
// it alone (RER-1685). Where it cannot be moved (Docker, a service user without sudo) it holds a restart
// back like a run, up to BACKGROUND_COMMAND_HOLD_MS: one that never ends (a bot, a server) must not keep
// a machine off every update.
export const BACKGROUND_COMMAND_HOLD_MS = 12 * 60 * 60 * 1000

// USER_HZ, the unit of the start time in /proc/<pid>/stat: 100 on every Linux the engine runs on.
const CLOCK_TICKS_PER_SECOND = 100
const COMMAND_MAX_CHARS = 200

// Long enough for what was only slow to end (an install, a build) to be over.
const MOVE_AFTER_MS = 60_000
const MOVE_ATTEMPTS = 3

// A browser's crash reporter forks itself away from the browser and lands under init with its
// environment: it is never a command the coworker left.
const CRASH_REPORTER = /crashpad/i

// `scope`: the systemd unit it was moved to, beside the engine.
export type LeftCommand = { pid: number; startedAt: string; agentId: string; sessionId: string | null; command: string; scope?: string }

type ProcStat = { comm: string; ppid: number; startTicks: number }

// The name in field 2 may hold spaces and parentheses: the fields are read after its last `)`.
export function parseProcStat(stat: string | null): ProcStat | null {
    if (!stat) return null
    const nameEnd = stat.lastIndexOf(')')
    const fields = stat.slice(nameEnd + 2).split(' ')
    const ppid = Number(fields[1])
    const startTicks = Number(fields[19])
    return Number.isInteger(ppid) && Number.isFinite(startTicks) ? { comm: stat.slice(stat.indexOf('(') + 1, nameEnd), ppid, startTicks } : null
}

export function bootTimeMs(read: ProcSource['read']): number | null {
    const seconds = read('/proc/stat')?.match(/^btime (\d+)/m)?.[1]
    return seconds ? Number(seconds) * 1000 : null
}

export const startedAtIso = (bootMs: number, startTicks: number): string => new Date(bootMs + (startTicks / CLOCK_TICKS_PER_SECOND) * 1000).toISOString()

function pidsOf(source: ProcSource, cgroup: WorkCgroup | null): number[] {
    try {
        return source.pids(cgroup)
    } catch {
        return []
    }
}

type Candidate = ProcStat & { pid: number; agentId: string; sessionId: string | null }

// A command a coworker started for a run carries both variables agentProcessEnv writes for a run: its
// id and its run class. The pooled MCP servers have no run class, the virtual display and the desktop
// no coworker id. It is left behind once its parent is neither the engine nor another such command: the
// shell that ran `nohup … &` returned and init adopted it. Only the top of each tree is listed, so a
// crawl and the browsers it drives are one command.
export function listLeftCommands(source: ProcSource = procSource, cgroup: WorkCgroup | null = activeWorkCgroup(), enginePid: number = process.pid): LeftCommand[] {
    const boot = bootTimeMs(source.read)
    if (boot === null) return []
    const candidates = new Map<number, Candidate>()
    for (const pid of pidsOf(source, cgroup)) {
        if (pid === enginePid) continue
        const environ = source.read(`/proc/${pid}/environ`)
        const agentId = environVar(environ, 'RERUN_AGENT_ID')
        if (!agentId || !environVar(environ, 'RERUN_RUN_CLASS')) continue
        const stat = parseProcStat(source.read(`/proc/${pid}/stat`))
        if (stat && !CRASH_REPORTER.test(stat.comm)) candidates.set(pid, { pid, agentId, sessionId: environVar(environ, 'RERUN_SESSION_ID'), ...stat })
    }
    return [...candidates.values()]
        .filter(candidate => candidate.ppid !== enginePid && !candidates.has(candidate.ppid))
        .map(({ pid, agentId, sessionId, startTicks }) => {
            const scope = leftScopeOf(source.read(`/proc/${pid}/cgroup`))
            return {
                pid,
                agentId,
                sessionId,
                startedAt: startedAtIso(boot, startTicks),
                command: (source.read(`/proc/${pid}/cmdline`) ?? '').split('\0').filter(Boolean).join(' ').slice(0, COMMAND_MAX_CHARS),
                ...(scope ? { scope } : {}),
            }
        })
}

// Every process under it, whatever its environment.
export function descendantsOf(pid: number, source: ProcSource = procSource, cgroup: WorkCgroup | null = activeWorkCgroup()): number[] {
    const children = new Map<number, number[]>()
    for (const candidate of pidsOf(source, cgroup)) {
        const parent = parseProcStat(source.read(`/proc/${candidate}/stat`))?.ppid
        if (parent !== undefined) children.set(parent, [...(children.get(parent) ?? []), candidate])
    }
    const found: number[] = []
    const next = [pid]
    for (let parent = next.pop(); parent !== undefined; parent = next.pop()) {
        const born = children.get(parent) ?? []
        found.push(...born)
        next.push(...born)
    }
    return found
}

export function holdingCommands(commands: LeftCommand[], now: Date = new Date()): LeftCommand[] {
    return commands.filter(command => !command.scope && now.getTime() - Date.parse(command.startedAt) < BACKGROUND_COMMAND_HOLD_MS)
}

const refusals = new Map<string, number>()
const refusalKey = ({ pid, startedAt }: LeftCommand) => `${pid} ${startedAt}`

export async function moveLeftCommandsOut(commands: LeftCommand[], source: ProcSource = procSource, now: Date = new Date()): Promise<void> {
    const keys = new Set(commands.map(refusalKey))
    for (const key of refusals.keys()) if (!keys.has(key)) refusals.delete(key)
    for (const command of commands) {
        const refused = refusals.get(refusalKey(command)) ?? 0
        if (refused >= MOVE_ATTEMPTS || (!command.scope && now.getTime() - Date.parse(command.startedAt) < MOVE_AFTER_MS)) continue
        try {
            const scope = command.scope ?? (await moveOutOfEngine(command.pid))
            if (!command.scope) logger.info({ agent: command.agentId, session: command.sessionId, pid: command.pid, scope }, 'left command moved beside the engine')
            await joinScope(scope, descendantsOf(command.pid, source).filter(pid => leftScopeOf(source.read(`/proc/${pid}/cgroup`)) !== scope))
        } catch (err) {
            refusals.set(refusalKey(command), refused + 1)
            logger.warn({ agent: command.agentId, pid: command.pid, err }, 'left command not moved beside the engine')
        }
    }
}

// A coworker that goes away takes along what it left running: no restart of the engine will any more.
export async function stopLeftCommandsOf(agentId: string, source: ProcSource = procSource): Promise<void> {
    const scopes = new Set(listLeftCommands(source).flatMap(command => (command.agentId === agentId && command.scope ? [command.scope] : [])))
    for (const scope of scopes) await stopScope(scope).catch(err => logger.warn({ agent: agentId, scope, err }, 'left command not stopped'))
}

let latest: LeftCommand[] = []

// What the last look found: /health answers from it without reading /proc itself.
export function sampledHoldingCommandCount(now: Date = new Date()): number {
    return holdingCommands(latest, now).length
}

export function startLeftCommandWatch(source: ProcSource = procSource): () => void {
    if (source.read('/proc/stat') === null) return () => {}
    let moving = false
    const look = () => {
        try {
            latest = listLeftCommands(source)
            rememberLeftCommands(latest)
        } catch (err) {
            logger.warn({ err }, 'left commands not listed')
            return
        }
        if (moving || latest.length === 0 || !scriptUnitsAvailable()) return
        moving = true
        void moveLeftCommandsOut(latest, source).finally(() => (moving = false))
    }
    look()
    const timer = setInterval(look, SAMPLE_INTERVAL_MS)
    timer.unref()
    return () => clearInterval(timer)
}
