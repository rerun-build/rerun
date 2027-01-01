import { MAX_TAUGHT_STEPS, TASK_SHOWN_TOOL, errorMessage, type CardPlace, type TaughtTask, type TeachStart, type TeachState } from '@rerun/contracts'
import { conflict, HttpError } from '../lib/errors.js'
import { nowIso } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { openCardTurn } from '../runtime/card-turn.js'
import { keepDraft } from '../taught-tasks/store.js'
import { recordGestures, type Recording } from './recorder.js'
import { lendScreen } from './screen-turn.js'
import { viewersOf } from './session.js'
import { handBackTakeover, joinableBrowser, keepTakeoverOpen, startTakeover } from './takeover.js'

const UNWATCHED_CHECK_MS = 15_000
const UNWATCHED_CHECKS_BEFORE_END = 4
const SCREEN_BUSY = 'This coworker is using its screen. Show it the task once it is done.'

type Teaching = {
    startedAt: string
    again?: string
    card: CardPlace
    recording: Recording | null
    watch?: NodeJS.Timeout
    giveBack: () => void
    ending?: Promise<TaughtTask | null>
}

const active = new Map<string, Teaching>()

const stateOf = ({ startedAt, recording }: Teaching): TeachState => ({ startedAt, steps: recording?.steps() ?? [] })

export function teachState(agentId: string): TeachState | null {
    const teaching = active.get(agentId)
    return teaching ? stateOf(teaching) : null
}

// A person shows the coworker a task in its own browser: they have the screen for themselves until they stop,
// leave it or let it sit, and what they did up to then is kept as a draft. Asked twice, it joins the one going on.
export async function startTeaching(agentId: string, { url, again, card }: TeachStart): Promise<TeachState> {
    const current = active.get(agentId)
    if (current) return stateOf(current)
    const giveBack = lendScreen(agentId)
    if (!giveBack) throw conflict(SCREEN_BUSY)
    const teaching: Teaching = { startedAt: nowIso(), again, card, recording: null, giveBack }
    active.set(agentId, teaching)
    const isOver = () => active.get(agentId) !== teaching || teaching.ending !== undefined
    try {
        await startTakeover(agentId, url)
        const context = await joinableBrowser(agentId)
        if (isOver()) return stateOf(teaching)
        if (!context) throw new HttpError(502, 'The browser of this coworker could not be opened.')
        const recording = await recordGestures(context, () => {
            keepTakeoverOpen(agentId)
            if (teaching.recording && teaching.recording.steps().length >= MAX_TAUGHT_STEPS) endAlone(agentId)
        })
        if (isOver()) {
            await recording.stop()
            return stateOf(teaching)
        }
        teaching.recording = recording
        context.once('close', () => endAlone(agentId))
        let unwatched = 0
        teaching.watch = setInterval(() => {
            unwatched = viewersOf(agentId) === 0 ? unwatched + 1 : 0
            if (unwatched >= UNWATCHED_CHECKS_BEFORE_END) endAlone(agentId)
        }, UNWATCHED_CHECK_MS)
        return stateOf(teaching)
    } catch (err) {
        if (active.get(agentId) === teaching) active.delete(agentId)
        giveBack()
        throw err
    }
}

const endAlone = (agentId: string): void => void endTeaching(agentId, { keep: true }).catch(err => logger.warn({ agent: agentId, err: errorMessage(err) }, 'a task shown was not kept'))

export async function endTeaching(agentId: string, { keep }: { keep: boolean }): Promise<TaughtTask | null> {
    const teaching = active.get(agentId)
    if (!teaching) return null
    return (teaching.ending ??= end(agentId, teaching, keep))
}

async function end(agentId: string, teaching: Teaching, keep: boolean): Promise<TaughtTask | null> {
    clearInterval(teaching.watch)
    try {
        await teaching.recording?.stop()
        const steps = teaching.recording?.steps().slice(0, MAX_TAUGHT_STEPS) ?? []
        // The page they started from is written down on its own: alone, nothing was shown.
        if (!keep || steps.length === 0 || (steps.length === 1 && steps[0]!.kind === 'open')) return null
        const { task, created } = await keepDraft(agentId, steps, teaching.again)
        if (created) leaveCard(agentId, task, teaching.card)
        return task
    } finally {
        active.delete(agentId)
        teaching.giveBack()
        handBackTakeover(agentId).catch(err => logger.warn({ agent: agentId, err: errorMessage(err) }, 'the browser was not handed back'))
    }
}

// The person is not kept waiting for a run to leave the conversation free.
function leaveCard(agentId: string, { slug, name }: TaughtTask, card: CardPlace): void {
    openCardTurn(agentId, card, { title: name, toolName: TASK_SHOWN_TOOL, input: { slug } })
        .then(turn => turn.write(`The user showed you a task in your browser, kept as "${slug}". It can run once they save it.`))
        .catch(err => logger.warn({ agent: agentId, task: slug, err: errorMessage(err) }, 'the card of a task shown was not written'))
}
