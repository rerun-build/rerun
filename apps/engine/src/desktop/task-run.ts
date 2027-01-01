import { TASK_RUN_TOOL, errorMessage, namedValues, type PageStepsResult, type RunTaughtTask, type TaughtRun, type TaughtRunStarted } from '@rerun/contracts'
import { readAgentConfig } from '../agents/loader.js'
import { badRequest, HttpError, notFound, screenBusy } from '../lib/errors.js'
import { logger } from '../lib/logger.js'
import { openCardTurn, type CardTurn } from '../runtime/card-turn.js'
import { guardText } from '../security/guard.js'
import { readTaughtTask } from '../taught-tasks/store.js'
import { pageScreen, refused } from './page-screen.js'
import { errorLine } from './page-steps.js'
import { mayReplay, replayTask, stepsWith } from './replay.js'
import { screenInUse } from './screen-turn.js'

const KEPT_AFTER_MS = 5 * 60_000

const runs = new Map<string, TaughtRun & { agentId: string }>()
const busy = new Set<string>()

export function taskRun(agentId: string, toolCallId: string): TaughtRun | null {
    const run = runs.get(toolCallId)
    return run?.agentId === agentId ? { steps: run.steps, done: run.done } : null
}

// A person runs a task they saved, with no model behind it: it starts at once or says why not, and what
// became of it is written in the conversation, where the coworker reads it on its next turn.
export async function startTaskRun(agentId: string, slug: string, { values, card }: RunTaughtTask): Promise<TaughtRunStarted> {
    const task = await readTaughtTask(agentId, slug)
    if (!task?.saved) throw notFound('task')
    const config = await readAgentConfig(agentId)
    if (!mayReplay(config)) throw new HttpError(403, 'This coworker may not act in its browser. Its Capabilities settings say so.')
    const filled = stepsWith(task.saved, values)
    if ('problem' in filled) throw badRequest(filled.problem)
    if (busy.has(agentId) || screenInUse(agentId)) throw screenBusy()
    busy.add(agentId)
    let turn: CardTurn
    try {
        turn = await openCardTurn(agentId, card, { title: task.name, toolName: TASK_RUN_TOOL, input: { slug, values: namedValues(values) } })
    } catch (err) {
        busy.delete(agentId)
        throw err
    }
    const { sessionId, toolCallId, write } = turn
    const run = { agentId, steps: [], done: false } as TaughtRun & { agentId: string }
    runs.set(toolCallId, run)
    const screen = pageScreen(agentId, config.browserAllowedSites, {})
    const { saved: version } = task

    const finish = async () => {
        let result: PageStepsResult
        try {
            result = await replayTask(screen, { version, values, allowedSites: config.browserAllowedSites, onStep: steps => (run.steps = [...steps]) })
        } catch (err) {
            result = refused(errorLine(err))
        } finally {
            screen.release()
            busy.delete(agentId)
        }
        Object.assign(run, { steps: result.steps, done: true })
        try {
            await write(await guardText({ caller: { id: agentId } })('web', JSON.stringify(result)))
        } finally {
            setTimeout(() => runs.delete(toolCallId), KEPT_AFTER_MS).unref()
        }
    }
    finish().catch(err => logger.warn({ agent: agentId, task: slug, err: errorMessage(err) }, 'what became of a task run was not written'))
    return { sessionId, toolCallId }
}
