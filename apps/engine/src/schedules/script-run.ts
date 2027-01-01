import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { constants } from 'node:os'
import { resolve, sep } from 'node:path'
import { bestEffort, errorMessage, SCRIPT_DEFAULT_FOLDER, SCRIPT_DEFAULT_TIMEOUT_SEC, SCRIPT_TIMEOUT_EXIT_CODE, scheduleScriptSchema, type ScheduleScript } from '@rerun/contracts'
import { listAgentIdsOnDisk } from '../agents/loader.js'
import { agentProcessEnv } from '../agents/process-env.js'
import { getAgent } from '../agents/registry.js'
import type { LoadedAgent } from '../agents/types.js'
import { fileAuthorOf, fileRunWrites } from '../brain/files.js'
import { sharedDir } from '../config/paths.js'
import { getRun, listRunningScriptRuns, SCRIPT_RUN_SESSION_ID, startScriptRun, type InterruptedRun } from '../db/repos/runs.js'
import { systemDbExists } from '../db/systemDb.js'
import { childProcessEnv } from '../lib/child-env.js'
import { commandShell, shellArgs } from '../lib/command-shell.js'
import { nowIso } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { withRetry } from '../lib/retry.js'
import { sendNotification } from '../runtime/notify.js'
import { clearScriptUnit, launchScriptUnit, scriptUnitEnd, scriptUnitOutput, scriptUnits, scriptUnitsAvailable, stopScriptUnit, type ScriptUnit } from '../runtime/resources/script-units.js'
import { claimRoutine, registerRunAbort, setRunCancel, setRunDetached, unregisterRunAbort } from '../runtime/run-control.js'
import { assertCommandAllowed } from '../tools/sandbox.js'
import { deleteFiredOneOff, markFired, readSchedule, type Schedule } from './loader.js'
import { runOnComputer } from './script-remote.js'
import { runTaskRoutine } from './task-routine.js'
import { cancelledResult, failure, keepTail, settleAndAnnounce, timedOutResult, timeoutLabel, SCRIPT_OUTPUT_MAX_CHARS, type CommandResult } from './script-result.js'

const KILL_GRACE_MS = 5_000
// After the shell exits, what it printed last still has this long to come through. A process it left
// in the background keeps the pipes open and is left to run.
const PIPE_DRAIN_MS = 2_000

// `shared/…` is the folder every coworker of the workspace shares, `workspace/…` this coworker's own.
// Anything else, or a path climbing out of them, is refused: the routine names a folder the Files tab
// shows, not a place on the machine.
export function scriptFolderPath(workspace: string, folder: string): string | null {
    const [root, ...rest] = (folder.trim() || SCRIPT_DEFAULT_FOLDER).split(/[\\/]+/).filter(Boolean)
    const base = root === 'shared' ? sharedDir() : root === 'workspace' ? workspace : null
    if (!base) return null
    const path = resolve(base, ...rest)
    return path === base || path.startsWith(base + sep) ? path : null
}

export function isValidScriptFolder(folder: string): boolean {
    return scriptFolderPath(resolve(sep, 'workspace'), folder) !== null
}

function signalExitCode(signal: NodeJS.Signals | null): number | null {
    const number = signal ? constants.signals[signal] : undefined
    return number ? 128 + number : null
}

// Runs in a process group of its own, so the limit or a cancel stops what the command started too.
export function runShellCommand({ command, cwd, env, timeoutMs, abort }: { command: string; cwd: string; env: Record<string, string>; timeoutMs: number; abort?: AbortSignal }): Promise<CommandResult> {
    return new Promise(done => {
        let output = ''
        let stopped: 'limit' | 'cancel' | null = null
        let killTimer: NodeJS.Timeout | undefined
        let drainTimer: NodeJS.Timeout | undefined
        let settled = false
        const shell = commandShell()
        const child = spawn(shell, shellArgs(shell, command), { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
        const killGroup = (signal: NodeJS.Signals) => {
            try {
                if (child.pid) process.kill(-child.pid, signal)
            } catch {
                // Already gone.
            }
        }
        const stop = (reason: 'limit' | 'cancel') => {
            if (stopped || settled) return
            stopped = reason
            killGroup('SIGTERM')
            killTimer = setTimeout(() => killGroup('SIGKILL'), KILL_GRACE_MS)
        }
        const onAbort = () => stop('cancel')
        const finish = (result: Omit<CommandResult, 'output'>) => {
            if (settled) return
            settled = true
            // A run that says it was stopped leaves nothing running: what outlived the SIGTERM of a
            // shell that died of it would otherwise never be killed.
            if (stopped) killGroup('SIGKILL')
            clearTimeout(timer)
            clearTimeout(killTimer)
            clearTimeout(drainTimer)
            abort?.removeEventListener('abort', onAbort)
            done({ ...result, output: keepTail(output) })
        }
        const ended = (code: number | null, signal: NodeJS.Signals | null): Omit<CommandResult, 'output'> => {
            if (stopped === 'limit') return { exitCode: SCRIPT_TIMEOUT_EXIT_CODE, timedOut: true, error: `Stopped after ${timeoutLabel(timeoutMs / 1000)}` }
            const exitCode = code ?? signalExitCode(signal)
            if (stopped === 'cancel') return { exitCode, timedOut: false, cancelled: true, error: 'Stopped' }
            return { exitCode, timedOut: false, error: exitCode === 0 ? null : signal ? `Killed by ${signal}` : `Exit code ${exitCode}` }
        }
        const keep = (chunk: Buffer) => {
            output += chunk.toString('utf8')
            if (output.length > SCRIPT_OUTPUT_MAX_CHARS * 2) output = output.slice(-SCRIPT_OUTPUT_MAX_CHARS - 1)
        }
        const timer = setTimeout(() => stop('limit'), timeoutMs)
        if (abort?.aborted) onAbort()
        else abort?.addEventListener('abort', onAbort, { once: true })
        child.stdout.on('data', keep)
        child.stderr.on('data', keep)
        child.on('error', err => finish({ exitCode: null, timedOut: false, error: err.message }))
        child.on('exit', (code, signal) => {
            clearTimeout(timer)
            drainTimer = setTimeout(() => {
                child.stdout.destroy()
                child.stderr.destroy()
                finish(ended(code, signal))
            }, PIPE_DRAIN_MS)
        })
        child.on('close', (code, signal) => finish(ended(code, signal)))
    })
}

function unitResult(unit: ScriptUnit | null, output: string, { timeoutSec, cancelled }: { timeoutSec: number; cancelled: boolean }): CommandResult {
    if (cancelled) return cancelledResult(output)
    if (!unit) return { exitCode: null, output, timedOut: false, error: 'Stopped by the machine before its end' }
    if (unit.timedOut) return timedOutResult(output, timeoutSec)
    const exitCode = unit.killed ? 128 + unit.status : unit.status
    return { exitCode, output, timedOut: false, error: exitCode === 0 ? null : `Exit code ${exitCode}` }
}

async function followUnit(runId: string, timeoutSec: number, abort: AbortSignal): Promise<CommandResult> {
    const stop = () => void stopScriptUnit(runId)
    if (abort.aborted) stop()
    else abort.addEventListener('abort', stop, { once: true })
    const unit = await scriptUnitEnd(runId)
    abort.removeEventListener('abort', stop)
    const output = keepTail(await scriptUnitOutput(runId, SCRIPT_OUTPUT_MAX_CHARS))
    await clearScriptUnit(runId)
    return unitResult(unit, output, { timeoutSec, cancelled: abort.aborted })
}

type FiredScript = { agent: LoadedAgent; schedule: Schedule; script: ScheduleScript; runId: string; abort: AbortSignal }

function execute({ agent, schedule, script, runId, abort }: FiredScript): Promise<CommandResult> {
    if (script.task) return runTaskRoutine(agent, script.task, script.timeoutSec, abort)
    if (script.runsOn) return runOnComputer(agent, schedule.body, script, { runId, slug: schedule.slug, name: schedule.name, abort })
    return runOnWorkspaceMachine(agent, schedule.body, script, abort, runId)
}

async function runOnWorkspaceMachine(agent: LoadedAgent, command: string, script: ScheduleScript, abort: AbortSignal, runId: string): Promise<CommandResult> {
    const { cwd: workspace, env: agentEnv } = agentProcessEnv(agent)
    const cwd = scriptFolderPath(workspace, script.folder)
    if (!cwd) return failure(`The folder ${script.folder} is not inside shared/ or workspace/.`)
    mkdirSync(sharedDir(), { recursive: true })
    if (!existsSync(cwd)) return failure(`The folder ${script.folder} does not exist.`)
    try {
        assertCommandAllowed(command)
    } catch (err) {
        return failure((err as Error).message)
    }
    const { timeoutSec } = script
    const env = childProcessEnv(agentEnv)
    const notStarted = scriptUnitsAvailable() ? await launchScriptUnit({ runId, command, cwd, env, timeoutSec }).then(() => null, errorMessage) : 'no systemd'
    if (notStarted === null) {
        setRunDetached(runId)
        return followUnit(runId, timeoutSec, abort)
    }
    if (scriptUnitsAvailable()) logger.warn({ agent: agent.id, runId, reason: notStarted }, 'script not started beside the engine, running inside it')
    return runShellCommand({ command, cwd, env, timeoutMs: timeoutSec * 1000, abort })
}

// `oneOff`: the routine as the scheduler fired it, when it leaves the list once it did its job.
type ScriptRun = { agentId: string; agentName: string; runId: string; startedAt: string; schedule: Pick<Schedule, 'slug' | 'name' | 'script'>; oneOff: { fired: Schedule; firedAt: string } | null }

const oneOffOf = (fired: Schedule, firedAt: string | null): ScriptRun['oneOff'] => (fired.runAt && firedAt ? { fired, firedAt } : null)

function settleOnceOver({ agentId, agentName, runId, startedAt, schedule, oneOff }: ScriptRun, running: Promise<CommandResult>): Promise<void> {
    const settled = running
        .catch((err: unknown) => failure(errorMessage(err)))
        .then(async result => {
            if (!schedule.script?.runsOn) await fileRunWrites({ agentId, author: fileAuthorOf(agentName, schedule.name), sinceMs: Date.parse(startedAt) })
            await settleAndAnnounce(agentId, runId, schedule, result)
            if (result.cancelled) return
            if (result.exitCode !== 0) logger.warn({ agent: agentId, schedule: schedule.slug, exitCode: result.exitCode, error: result.error }, 'script routine failed')
            else if (oneOff) await deleteFiredOneOff(agentId, oneOff.fired, oneOff.firedAt)
        })
        .catch(err => logger.error({ agent: agentId, schedule: schedule.slug, err }, 'script routine could not be settled'))
        .finally(() => unregisterRunAbort(runId))
    setRunCancel(runId, () => settled)
    return settled
}

// No model, no conversation: the command runs as it is and its run keeps the exit code and the end of
// what it printed. Stamped before the launch for the same reason as a coworker's routine. The run is
// live like any other, a cancel stops it; an update of the engine waits only for one that runs inside it.
export async function fireScript(agent: LoadedAgent, schedule: Schedule, opts?: { markFired?: boolean; runId?: string }): Promise<{ runId: string; settled: Promise<void> }> {
    const script = schedule.script ?? scheduleScriptSchema.parse({})
    const stamped = opts?.markFired !== false
    const firedAt = nowIso()
    if (stamped) await markFired(agent.id, schedule.slug, firedAt)
    const run = await startScriptRun(agent.id, schedule.slug, opts?.runId)
    bestEffort(sendNotification({ event: 'agent.run.started', kind: 'info', agentId: agent.id, sessionId: null, runId: run.id, message: 'schedule', metadata: { starter: { kind: 'schedule', id: schedule.slug }, script: true }, source: 'schedule', title: schedule.name }), 'script routine start notification failed', { agent: agent.id, run: run.id })
    const { signal } = registerRunAbort(run.id, agent.id, { script: true })
    logger.info({ agent: agent.id, schedule: schedule.slug, runId: run.id, runsOn: script.runsOn ?? 'workspace', task: script.task?.slug }, 'script routine fired')

    const running = execute({ agent, schedule, script, runId: run.id, abort: signal })
    const settled = settleOnceOver({ agentId: agent.id, agentName: agent.config.name, runId: run.id, startedAt: firedAt, schedule: { ...schedule, script }, oneOff: oneOffOf(schedule, stamped ? firedAt : null) }, running)
    return { runId: run.id, settled }
}

async function unitsAtBoot(): Promise<Map<string, ScriptUnit>> {
    if (!scriptUnitsAvailable()) return new Map()
    return withRetry(scriptUnits, { delaysMs: [1_000, 3_000] })
}

// The runs a restart of the engine did not interrupt, for `reconcileInterruptedRuns` to leave running and
// `resumeScriptUnits` to take up again.
export async function outlivesRestart(): Promise<(run: InterruptedRun) => Promise<boolean>> {
    const units = await unitsAtBoot().catch(err => {
        logger.error({ err }, 'script units not read at boot')
        return new Map<string, ScriptUnit>()
    })
    return async run => run.sessionId === SCRIPT_RUN_SESSION_ID && units.has(run.id)
}

function takeUp(run: ScriptRun, running: (abort: AbortSignal) => Promise<CommandResult>): void {
    const { agentId, runId, schedule } = run
    const { signal } = registerRunAbort(runId, agentId, { script: true, detached: true })
    claimRoutine(schedule.slug, { agentId, runId, script: true, started: Promise.resolve({ runId, sessionId: SCRIPT_RUN_SESSION_ID }) })
    void settleOnceOver(run, running(signal))
}

// After a restart of the engine, the scripts that went on without it are live runs again, and one that
// ended meanwhile is settled.
export async function resumeScriptUnits(): Promise<void> {
    if (!scriptUnitsAvailable()) return
    const units = await unitsAtBoot()
    let everyRunRead = true
    let resumed = 0
    for (const agentId of await listAgentIdsOnDisk()) {
        if (!systemDbExists(agentId)) continue
        try {
            const agentName = (await getAgent(agentId)).config.name
            for (const { id: runId, triggerSlug, startedAt } of await listRunningScriptRuns(agentId)) {
                if (!units.delete(runId)) continue
                const slug = triggerSlug ?? runId
                const schedule = await readSchedule(agentId, slug).catch(() => null)
                takeUp({ agentId, agentName, runId, startedAt, schedule: schedule ?? { slug, name: slug, script: null }, oneOff: schedule && oneOffOf(schedule, schedule.lastRunAt) }, abort => followUnit(runId, schedule?.script?.timeoutSec ?? SCRIPT_DEFAULT_TIMEOUT_SEC, abort))
                resumed++
            }
        } catch (err) {
            everyRunRead = false
            logger.error({ agent: agentId, err }, 'scripts of a coworker not resumed')
        }
    }
    if (resumed > 0) logger.info({ scripts: resumed }, 'scripts resumed after a restart')
    // A run given up on elsewhere (an older engine ran meanwhile) must not leave a second copy running.
    if (everyRunRead) bestEffort(stopUnits([...units]), 'scripts no run follows not stopped')
}

// What the scripts of a coworker left running in the background: it goes with the coworker, since no restart
// of the engine stops it any more.
export async function stopLeftoversOf(agentId: string): Promise<void> {
    if (!scriptUnitsAvailable()) return
    try {
        for (const runId of (await scriptUnits()).keys()) {
            if (!(await getRun(agentId, runId))) continue
            await stopScriptUnit(runId)
            await clearScriptUnit(runId)
        }
    } catch (err) {
        logger.warn({ agent: agentId, err }, 'what its scripts left running not stopped')
    }
}

async function stopUnits(units: [string, ScriptUnit][]): Promise<void> {
    for (const [runId, unit] of units) {
        if (unit.alive) {
            logger.warn({ runId }, 'stopping a script no run follows')
            await stopScriptUnit(runId)
        }
        await clearScriptUnit(runId)
    }
}
