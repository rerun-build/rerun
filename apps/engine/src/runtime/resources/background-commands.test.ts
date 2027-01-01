import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProcSource } from './monitor.js'

const systemd = vi.hoisted(() => ({ refuses: false, refusesChildren: false, joins: 0, moved: [] as number[], joined: [] as Array<{ scope: string; pids: number[] }>, stopped: [] as string[] }))
vi.mock('./script-units.js', async importOriginal => ({
    ...(await importOriginal<typeof import('./script-units.js')>()),
    moveOutOfEngine: async (pid: number) => {
        systemd.moved.push(pid)
        if (systemd.refuses) throw new Error('No such process')
        return `rerun-left-${pid}.scope`
    },
    joinScope: async (scope: string, pids: number[]) => {
        systemd.joins++
        if (systemd.refusesChildren) throw new Error('Process migration not available on non-delegated units.')
        systemd.joined.push({ scope, pids })
    },
    stopScope: async (scope: string) => void systemd.stopped.push(scope),
}))

const { BACKGROUND_COMMAND_HOLD_MS, descendantsOf, holdingCommands, listLeftCommands, moveLeftCommandsOut, parseProcStat, stopLeftCommandsOf } = await import('./background-commands.js')

const ENGINE = 500
const BOOT_SECONDS = 1_796_000_000
const env = (vars: Record<string, string>) => Object.entries(vars).map(([key, value]) => `${key}=${value}`).join('\0')
const RUN_ENV = env({ PATH: '/usr/bin', RERUN_AGENT_ID: 'agent-1', RERUN_RUN_CLASS: 'interactive', RERUN_SESSION_ID: 'session-1' })
// Field 22 (start time) in ticks of 1/100 s since boot.
const stat = (pid: number, comm: string, ppid: number, startSecondsAfterBoot: number) => `${pid} (${comm}) S ${ppid} ${pid} ${pid} 0 -1 4194560 0 0 0 0 0 0 0 0 20 0 1 0 ${startSecondsAfterBoot * 100} 1000 100`

type Proc = { pid: number; comm: string; ppid: number; start: number; environ: string; cmdline?: string; scope?: string }

function machine(procs: Proc[]): ProcSource {
    const files: Record<string, string> = { '/proc/stat': `cpu 1 2 3\nbtime ${BOOT_SECONDS}\n` }
    for (const proc of procs) {
        files[`/proc/${proc.pid}/stat`] = stat(proc.pid, proc.comm, proc.ppid, proc.start)
        files[`/proc/${proc.pid}/environ`] = proc.environ
        files[`/proc/${proc.pid}/cgroup`] = proc.scope ? `0::/rerun.slice/rerun-scripts.slice/${proc.scope}\n` : '0::/system.slice/rerun.service/work/interactive\n'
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

describe('moving a left command beside the engine', () => {
    beforeEach(() => {
        systemd.refuses = false
        systemd.refusesChildren = false
        systemd.joins = 0
        systemd.moved.length = 0
        systemd.joined.length = 0
        systemd.stopped.length = 0
    })

    const crawl = (scope?: string): Proc[] => [
        { pid: 700, comm: 'python3', ppid: 1, start: 60, environ: RUN_ENV, scope },
        { pid: 701, comm: 'chrome', ppid: 700, start: 61, environ: RUN_ENV },
        // Its environment was emptied: it is still a child of the crawl.
        { pid: 702, comm: 'helper', ppid: 701, start: 61, environ: '' },
        { pid: 800, comm: 'sh', ppid: ENGINE, start: 60, environ: RUN_ENV },
    ]
    const move = (source: ProcSource, secondsAfterBoot: number) => moveLeftCommandsOut(listLeftCommands(source, null, ENGINE), source, at(secondsAfterBoot))

    it('finds everything a command started, whatever its environment', () => {
        expect(descendantsOf(700, machine(crawl()), null).sort()).toEqual([701, 702])
    })

    it('waits a minute, then moves it with what it started', async () => {
        const source = machine(crawl())
        await move(source, 100)
        expect(systemd.moved).toEqual([])
        await move(source, 121)
        expect(systemd.moved).toEqual([700])
        expect(systemd.joined).toEqual([{ scope: 'rerun-left-700.scope', pids: [701, 702] }])
    })

    it('holds nothing back once moved, and still counts as a command a reboot would stop', async () => {
        const source = machine(crawl('rerun-left-700.scope'))
        const left = listLeftCommands(source, null, ENGINE)
        expect(left).toEqual([expect.objectContaining({ pid: 700, scope: 'rerun-left-700.scope' })])
        expect(holdingCommands(left, at(121))).toEqual([])
        await move(source, 200)
        expect(systemd.moved).toEqual([])
    })

    it('gives up after three refusals: the command holds the engine as it did before', async () => {
        systemd.refuses = true
        const source = machine(crawl())
        for (let look = 0; look < 5; look++) await move(source, 200 + look)
        expect(systemd.moved).toHaveLength(3)
        expect(holdingCommands(listLeftCommands(source, null, ENGINE), at(210))).toHaveLength(1)
    })

    it('brings along later what a moved command had left behind, and stops asking after three refusals', async () => {
        const source = machine([{ pid: 750, comm: 'python3', ppid: 1, start: 60, environ: RUN_ENV, scope: 'rerun-left-750.scope' }, { pid: 751, comm: 'chrome', ppid: 750, start: 61, environ: RUN_ENV }])
        await move(source, 200)
        expect(systemd.joined).toEqual([{ scope: 'rerun-left-750.scope', pids: [751] }])
        systemd.refusesChildren = true
        for (let look = 0; look < 5; look++) await move(source, 201 + look)
        expect(systemd.joins).toBe(4)
        expect(systemd.moved).toEqual([])
    })

    it('stops those of a coworker that goes away, and no other', async () => {
        const other = env({ RERUN_AGENT_ID: 'agent-2', RERUN_RUN_CLASS: 'interactive' })
        const source = machine([...crawl('rerun-left-700.scope'), { pid: 900, comm: 'node', ppid: 1, start: 60, environ: other, scope: 'rerun-left-900.scope' }])
        await stopLeftCommandsOf('agent-1', source)
        expect(systemd.stopped).toEqual(['rerun-left-700.scope'])
    })
})
