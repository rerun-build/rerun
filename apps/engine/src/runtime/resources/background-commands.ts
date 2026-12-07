import { logger } from '../../lib/logger.js'
import { activeWorkCgroup, type WorkCgroup } from './cgroups.js'
import { environVar, procSource, SAMPLE_INTERVAL_MS, type ProcSource } from './monitor.js'
import { rememberLeftCommands } from './stopped-commands.js'

// A coworker's `nohup python3 crawl.py &` outlives the turn that started it, but not the engine: on a
// restart systemd stops the whole cgroup of the service, and the update and the nightly backup restart
// it as soon as no run is in flight (RER-780). Such a command holds a restart back like a run, up to
// BACKGROUND_COMMAND_HOLD_MS: one that never ends (a bot, a server) must not keep a machine off every
// update and every backup.
export const BACKGROUND_COMMAND_HOLD_MS = 12 * 60 * 60 * 1000

// USER_HZ, the unit of the start time in /proc/<pid>/stat: 100 on every Linux the engine runs on.
const CLOCK_TICKS_PER_SECOND = 100
const COMMAND_MAX_CHARS = 200

// A browser's crash reporter forks itself away from the browser and lands under init with its
// environment: it is never a command the coworker left.
const CRASH_REPORTER = /crashpad/i

export type LeftCommand = { pid: number; startedAt: string; agentId: string; sessionId: string | null; command: string }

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
        .map(({ pid, agentId, sessionId, startTicks }) => ({
            pid,
            agentId,
            sessionId,
            startedAt: startedAtIso(boot, startTicks),
            command: (source.read(`/proc/${pid}/cmdline`) ?? '').split('\0').filter(Boolean).join(' ').slice(0, COMMAND_MAX_CHARS),
        }))
}

export function holdingCommands(commands: LeftCommand[], now: Date = new Date()): LeftCommand[] {
    return commands.filter(command => now.getTime() - Date.parse(command.startedAt) < BACKGROUND_COMMAND_HOLD_MS)
}

let latest: LeftCommand[] = []

// What the last look found: /health answers from it without reading /proc itself.
export function sampledHoldingCommandCount(now: Date = new Date()): number {
    return holdingCommands(latest, now).length
}

export function startLeftCommandWatch(source: ProcSource = procSource): () => void {
    if (source.read('/proc/stat') === null) return () => {}
    const look = () => {
        try {
            latest = listLeftCommands(source)
            rememberLeftCommands(latest)
        } catch (err) {
            logger.warn({ err: String(err) }, 'left commands not listed')
        }
    }
    look()
    const timer = setInterval(look, SAMPLE_INTERVAL_MS)
    timer.unref()
    return () => clearInterval(timer)
}
