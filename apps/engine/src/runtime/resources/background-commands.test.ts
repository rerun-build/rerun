import { describe, expect, it } from 'vitest'
import { BACKGROUND_COMMAND_HOLD_MS, holdingCommands, listLeftCommands, parseProcStat } from './background-commands.js'
import type { ProcSource } from './monitor.js'

const ENGINE = 500
const BOOT_SECONDS = 1_796_000_000
const env = (vars: Record<string, string>) => Object.entries(vars).map(([key, value]) => `${key}=${value}`).join('\0')
const RUN_ENV = env({ PATH: '/usr/bin', RERUN_AGENT_ID: 'agent-1', RERUN_RUN_CLASS: 'interactive', RERUN_SESSION_ID: 'session-1' })
// Field 22 (start time) in ticks of 1/100 s since boot.
const stat = (pid: number, comm: string, ppid: number, startSecondsAfterBoot: number) => `${pid} (${comm}) S ${ppid} ${pid} ${pid} 0 -1 4194560 0 0 0 0 0 0 0 0 20 0 1 0 ${startSecondsAfterBoot * 100} 1000 100`

type Proc = { pid: number; comm: string; ppid: number; start: number; environ: string; cmdline?: string }

function machine(procs: Proc[]): ProcSource {
    const files: Record<string, string> = { '/proc/stat': `cpu 1 2 3\nbtime ${BOOT_SECONDS}\n` }
    for (const proc of procs) {
        files[`/proc/${proc.pid}/stat`] = stat(proc.pid, proc.comm, proc.ppid, proc.start)
        files[`/proc/${proc.pid}/environ`] = proc.environ
        files[`/proc/${proc.pid}/cmdline`] = (proc.cmdline ?? proc.comm).split(' ').join('\0') + '\0'
    }
    return { read: path => files[path] ?? null, pids: () => [ENGINE, ...procs.map(proc => proc.pid)], statfs: () => null }
}

const at = (secondsAfterBoot: number) => new Date((BOOT_SECONDS + secondsAfterBoot) * 1000)

describe('parseProcStat', () => {
    it('reads the parent and the start time past a name holding spaces and parentheses', () => {
        expect(parseProcStat(stat(42, 'weird (name) x', 1, 30))).toEqual({ comm: 'weird (name) x', ppid: 1, startTicks: 3000 })
        expect(parseProcStat(null)).toBeNull()
    })
})

describe('listLeftCommands', () => {
    it('lists the command a coworker left running once its shell returned', () => {
        const source = machine([{ pid: 700, comm: 'python3', ppid: 1, start: 60, environ: RUN_ENV, cmdline: 'python3 scrape/full_crawl.py --all' }])
        expect(listLeftCommands(source, null, ENGINE)).toEqual([{ pid: 700, agentId: 'agent-1', sessionId: 'session-1', startedAt: at(60).toISOString(), command: 'python3 scrape/full_crawl.py --all' }])
    })

    it('counts a crawl and the browsers it drives as one command', () => {
        const source = machine([
            { pid: 700, comm: 'python3', ppid: 1, start: 60, environ: RUN_ENV },
            { pid: 701, comm: 'chrome', ppid: 700, start: 61, environ: RUN_ENV },
            { pid: 702, comm: 'chrome', ppid: 701, start: 61, environ: RUN_ENV },
            // Chromium's crash reporter forks itself away from the browser: init adopts it.
            { pid: 703, comm: 'chrome_crashpad', ppid: 1, start: 61, environ: RUN_ENV },
            { pid: 704, comm: 'chrome_crashpad', ppid: 703, start: 61, environ: RUN_ENV },
        ])
        expect(listLeftCommands(source, null, ENGINE).map(command => command.pid)).toEqual([700])
    })

    it('leaves out the crash reporter of a browser the engine keeps open for the next turn', () => {
        const source = machine([
            { pid: 750, comm: 'chrome', ppid: ENGINE, start: 60, environ: RUN_ENV },
            { pid: 751, comm: 'chrome_crashpad', ppid: 1, start: 60, environ: RUN_ENV },
        ])
        expect(listLeftCommands(source, null, ENGINE)).toEqual([])
    })

    it('has no conversation for a command started outside one', () => {
        const source = machine([{ pid: 700, comm: 'python3', ppid: 1, start: 60, environ: env({ RERUN_AGENT_ID: 'agent-1', RERUN_RUN_CLASS: 'background' }) }])
        expect(listLeftCommands(source, null, ENGINE)[0]?.sessionId).toBeNull()
    })

    it('leaves out what a run in flight is doing, the pooled MCP servers and the desktop', () => {
        const source = machine([
            // A shell command of a run, and what a CLI coworker runs under it.
            { pid: 710, comm: 'sh', ppid: ENGINE, start: 60, environ: RUN_ENV },
            { pid: 711, comm: 'claude', ppid: ENGINE, start: 60, environ: RUN_ENV },
            { pid: 712, comm: 'bash', ppid: 711, start: 61, environ: RUN_ENV },
            // A pooled MCP server carries the coworker's id but no run class, nor do its children.
            { pid: 720, comm: 'node', ppid: 1, start: 60, environ: env({ RERUN_AGENT_ID: 'agent-1' }) },
            // The virtual display carries a run class but no coworker.
            { pid: 730, comm: 'Xvfb', ppid: 1, start: 60, environ: env({ RERUN_RUN_CLASS: 'interactive' }) },
            { pid: 740, comm: 'cron', ppid: 1, start: 1, environ: env({ PATH: '/usr/bin' }) },
        ])
        expect(listLeftCommands(source, null, ENGINE)).toEqual([])
    })

    it('reads nothing on a machine without /proc', () => {
        expect(listLeftCommands({ read: () => null, pids: () => [1, 2], statfs: () => null }, null, ENGINE)).toEqual([])
        expect(listLeftCommands({ read: () => null, pids: () => { throw new Error('ENOENT') }, statfs: () => null }, null, ENGINE)).toEqual([])
    })
})

describe('holdingCommands', () => {
    it('holds a restart back for 12 hours at most', () => {
        const source = machine([
            { pid: 700, comm: 'python3', ppid: 1, start: 60, environ: RUN_ENV },
            { pid: 800, comm: 'bot', ppid: 1, start: 0, environ: RUN_ENV },
        ])
        const left = listLeftCommands(source, null, ENGINE)
        const twelveHours = BACKGROUND_COMMAND_HOLD_MS / 1000
        expect(holdingCommands(left, at(3600)).map(command => command.pid)).toEqual([700, 800])
        expect(holdingCommands(left, at(twelveHours + 30)).map(command => command.pid)).toEqual([700])
        expect(holdingCommands(left, at(twelveHours + 61))).toEqual([])
    })
})
