import { SCRIPT_TIMEOUT_EXIT_CODE, type PageStepOutcome, type PageStepsResult, type RoutineTask } from '@rerun/contracts'
import type { LoadedAgent } from '../agents/types.js'
import { pageScreen } from '../desktop/page-screen.js'
import { errorLine } from '../desktop/page-steps.js'
import { mayReplay, replayTask, stepsWith } from '../desktop/replay.js'
import { readTaughtTask } from '../taught-tasks/store.js'
import { failure, keepTail, timeoutLabel, type CommandResult } from './script-result.js'

const MARKS: Record<PageStepOutcome['status'], string> = { done: '✓', failed: '✗', skipped: '–' }

const lineOf = ({ status, kind, target, value }: PageStepOutcome): string => `${MARKS[status]} ${kind} ${target}${value === undefined ? '' : `: ${value}`}`

// The reason comes last: it is the line a failure is told with.
const outputOf = (steps: readonly PageStepOutcome[], reason?: string): string => keepTail([...steps.map(lineOf), ...(reason ? [reason] : [])].join('\n'))

const gone = (slug: string): string => `No task is saved as "${slug}".`

// What keeps a routine from running this task as asked, null when nothing does.
export async function routineTaskRefusal(agentId: string, { slug, values }: RoutineTask): Promise<string | null> {
    const task = await readTaughtTask(agentId, slug)
    if (!task?.saved) return gone(slug)
    const filled = stepsWith(task.saved, values)
    return 'problem' in filled ? filled.problem : null
}

function resultOf({ status, steps, reason }: PageStepsResult): CommandResult {
    const done = status === 'done'
    return { exitCode: done ? 0 : 1, output: outputOf(steps, reason), timedOut: false, error: done ? null : (reason ?? 'The task stopped.') }
}

// Nobody watches a routine: a step that does not go through stops it there, and its failure is told.
export async function runTaskRoutine({ id, config }: LoadedAgent, { slug, values }: RoutineTask, timeoutSec: number, cancel: AbortSignal): Promise<CommandResult> {
    if (!mayReplay(config)) return failure('This coworker may not act in its browser. Its Capabilities settings say so.')
    const version = (await readTaughtTask(id, slug))?.saved
    if (!version) return failure(gone(slug))
    const limit = AbortSignal.timeout(timeoutSec * 1000)
    const screen = pageScreen(id, config.browserAllowedSites, {})
    let steps: readonly PageStepOutcome[] = []
    try {
        return resultOf(await replayTask(screen, { version, values, allowedSites: config.browserAllowedSites, signal: AbortSignal.any([cancel, limit]), onStep: next => (steps = [...next]) }))
    } catch (err) {
        if (cancel.aborted) return { exitCode: null, output: outputOf(steps), timedOut: false, cancelled: true, error: 'Stopped' }
        if (!limit.aborted) return { ...failure(errorLine(err)), output: outputOf(steps, errorLine(err)) }
        const error = `Stopped after ${timeoutLabel(timeoutSec)}`
        return { exitCode: SCRIPT_TIMEOUT_EXIT_CODE, output: outputOf(steps, error), timedOut: true, error }
    } finally {
        screen.release()
    }
}
