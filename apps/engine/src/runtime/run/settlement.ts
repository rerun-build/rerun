import type { LanguageModelUsage, ModelMessage } from 'ai'
import { FOREMAN_DISPLAY_NAME, RERUN_CONNECTION_ID, RUN_ERROR_CODES, type MessageAuthor, type RunErrorCode } from '@rerun/contracts'
import type { RunModel } from '../../agents/availability.js'
import { announceSignedOut, backupSearchAfter, pickBackup, type SwitchReason } from '../../agents/backups.js'
import { forgetCliThread } from '../../agents/cli-threads.js'
import { providerRuntime } from '../../agents/provider-registry.js'
import type { ModelOverride } from '../../agents/providers.js'
import { quickRepliesCall } from '../../agents/quick-replies-stream.js'
import type { LoadedAgent } from '../../agents/types.js'
import { fileAuthorOf, fileRunWrites } from '../../brain/files.js'
import { forgetRejectionAfterRun } from '../../connections/credential-rejections.js'
import { clearPlanLimitLatch } from '../../connections/plan-limits.js'
import { setAgentStatus } from '../../db/repos/agents.js'
import { appendMessage } from '../../db/repos/messages.js'
import { cancelRun, earlierAttemptsUsage, failRun, finishRun, setRunOutcome, type StepsUsage } from '../../db/repos/runs.js'
import { touchSession } from '../../db/repos/sessions.js'
import type { MessageRow } from '../../db/schema.js'
import { nowIso } from '../../lib/ids.js'
import { sum } from '../../lib/sum.js'
import { logger } from '../../lib/logger.js'
import { canonicalHitlName, findPendingHitl, isHitlToolName, type PendingHitl } from '../../tools/builtin/hitl.js'
import { clearBudgetLatch } from '../budget-latch.js'
import { keepInRunSummary } from '../compaction/in-run.js'
import { cachesBriefly, routineOf, runsWithoutBackups, type PartialResult, type RunTrigger, type SkillProposalNotice } from '../context.js'
import { wakeCallerOnCallEnd } from '../call-end-wake.js'
import { armIdleCompaction } from '../idle-compaction.js'
import { COMPACTION_IDLE_MIN_TOKENS } from '../compaction/config.js'
import { curateWhenDue } from '../curator-batch.js'
import { pauseForLimit, pauseForRetry, pausesOnLimit, pausesOnPassingFailure, withinLimitPause, type LimitResume } from '../limit-resume.js'
import type { AttemptOutcome, RunOutcome } from '../loop.js'
import { partialResultsNote } from '../partial-results.js'
import { errorMessageOf, switchReasonOf } from '../provider-errors.js'
import { memoryNoteForTurn, type workOomKills } from '../resources/monitor.js'
import { unregisterRunAbort } from '../run-control.js'
import { emitRunTerminal } from '../run-events.js'
import { stoppedTurn } from '../stopped-turn.js'
import type { streamedTurn } from '../streamed-turn.js'
import { emitHitlEvent, emitSkillProposalEvent } from './hitl-notifications.js'
import { dropQuietTurn, ranQuiet } from './quiet-routine.js'
import { applyRunErrorEffects, explainRunError } from './run-error.js'
import type { AttemptState } from './state.js'

// How a turn ends. Everything terminal about a run is expressed as one of these three and handed to
// `settle`, which is the single place that writes the row, frees the session and tells the hub.
export type Settlement =
    | { kind: 'done'; text: string; usage: LanguageModelUsage | undefined; costMicros: number | null; messages: ModelMessage[] }
    | { kind: 'error'; error: unknown; errorCode?: RunErrorCode | null; messages?: ModelMessage[] }
    | { kind: 'cancelled' }

// What the end of a run reads of the turn that ran: `runTurn` hands it over when the turn settles.
type RunEnd = {
    state: AttemptState
    baseAgent: LoadedAgent
    sessionId: string
    run: { id: string }
    userText: string
    trigger: RunTrigger
    author: MessageAuthor | undefined
    readOnly: boolean
    startedAt: number
    override: ModelOverride | undefined
    resume: LimitResume | undefined
    // The steps of the attempts a backup took this run over from.
    stepsBefore: number
    controller: AbortController
    tried: Set<string>
    triedModels: Set<string>
    streamed: ReturnType<typeof streamedTurn>
    partialResults: PartialResult[]
    skillProposals: SkillProposalNotice[]
    oomKillsAtStart: ReturnType<typeof workOomKills>
    failed: (what: string, level?: 'warn' | 'error') => (err: unknown) => undefined
    storeMessages: (messages: ModelMessage[]) => Promise<MessageRow[]>
    storeSwitches: (rows: MessageRow[]) => Promise<Map<string, unknown[]>>
    writeSidecar: (sidecar: Map<string, unknown[]>) => Promise<void>
    keepCliThread: () => Promise<void>
    closeOrForgetThread: () => Promise<void>
    handOver: (to: RunModel, options?: { afterSignInRenewal?: boolean; reason?: SwitchReason }) => Promise<AttemptOutcome>
    resolveStored: () => void
    resolveSettled: (outcome: AttemptOutcome) => void
}

const counted = (value: number | null | undefined): number | undefined => value ?? undefined

// The usage of a backup's turn is its own: the run also spent what the attempts before it did.
function withEarlierAttempts(usage: LanguageModelUsage, earlier: StepsUsage): LanguageModelUsage {
    return {
        ...usage,
        inputTokens: sum(usage.inputTokens, counted(earlier.inputTokens)),
        outputTokens: sum(usage.outputTokens, counted(earlier.outputTokens)),
        totalTokens: sum(usage.totalTokens, counted(earlier.totalTokens)),
        reasoningTokens: sum(usage.reasoningTokens, counted(earlier.reasoningTokens)),
        cachedInputTokens: sum(usage.cachedInputTokens, counted(earlier.cachedInputTokens)),
        inputTokenDetails: { ...usage.inputTokenDetails, cacheReadTokens: sum(usage.inputTokenDetails.cacheReadTokens, counted(earlier.cachedInputTokens)), cacheWriteTokens: sum(usage.inputTokenDetails.cacheWriteTokens, counted(earlier.cacheWriteTokens)) },
        outputTokenDetails: { ...usage.outputTokenDetails, reasoningTokens: sum(usage.outputTokenDetails.reasoningTokens, counted(earlier.reasoningTokens)) },
    }
}

function canonicalizeHitlNames(messages: ModelMessage[]): ModelMessage[] {
    return messages.map(m => {
        if (!Array.isArray(m.content)) return m
        let changed = false
        const content = m.content.map(part => {
            const p = part as { type?: string; toolName?: string }
            if ((p.type === 'tool-call' || p.type === 'tool-result') && isHitlToolName(p.toolName) && p.toolName !== canonicalHitlName(p.toolName)) {
                changed = true
                return { ...part, toolName: canonicalHitlName(p.toolName) }
            }
            return part
        })
        return changed ? ({ ...m, content } as ModelMessage) : m
    })
}

// Writes what the turn leaves behind (the transcript, the run row, the session), frees the agent
// and tells the hub, in that order.
export async function settleRun(end: RunEnd, settlement: Settlement): Promise<AttemptOutcome> {
    const { state, baseAgent, sessionId, run, userText, trigger, author, readOnly, startedAt, override, resume, stepsBefore, controller, tried, triedModels, streamed, partialResults, skillProposals, oomKillsAtStart, failed, storeMessages, storeSwitches, writeSidecar, keepCliThread, closeOrForgetThread, handOver, resolveStored, resolveSettled } = end
    await state.appendP.catch(() => {})
    if (!readOnly) await fileRunWrites({ agentId: state.agent.id, author: fileAuthorOf(state.agent.config.name, routineOf(trigger)), sinceMs: startedAt })

    let outcome: RunOutcome
    let pending: PendingHitl | null = null
    let text: string | undefined
    let usage: LanguageModelUsage | undefined
    let costMicros: number | null = null
    let pausedSince: string | null = null
    let pausedForRetry = false

    // What any run that went through records, whether its turn is kept or not: what it spent, the
    // attempts before a backup included, and the latches its success lifts.
    const settleSuccess = async (done: Extract<Settlement, { kind: 'done' }>) => {
        if (providerRuntime(state.provider).billsRerunCredit) clearBudgetLatch(state.model)
        const earlier = stepsBefore > 0 ? await earlierAttemptsUsage(state.agent.id, run.id, stepsBefore).catch(failed('reading the attempts before the backup')) : undefined
        usage = earlier && done.usage ? withEarlierAttempts(done.usage, earlier) : done.usage
        costMicros = earlier ? (sum(counted(done.costMicros), counted(earlier.costMicros)) ?? null) : done.costMicros
        await finishRun(state.agent.id, run.id, usage, state.steps, costMicros, state.contextUsage?.()).catch(failed('finishing the run', 'error'))
        if (state.connection) {
            forgetRejectionAfterRun(state.connection.id)
            clearPlanLimitLatch(state.connection.id, state.model)
        }
    }

    const quiet = settlement.kind === 'done' && ranQuiet(trigger, state.nothingNew, settlement.messages)

    if (settlement.kind === 'done' && quiet && trigger.source === 'schedule') {
        await dropQuietTurn(state.agent.id, sessionId, trigger.slug, await state.appendP.catch(() => undefined)).catch(failed('dropping the turn of a quiet routine run'))
        await setRunOutcome(state.agent.id, run.id, 'nothing_new').catch(failed('recording what a routine run found'))
        await settleSuccess(settlement)
        outcome = { kind: 'done' }
    } else if (settlement.kind === 'done') {
        const messages = canonicalizeHitlNames(settlement.messages)
        const rows = await storeMessages(messages)
        const answerRow = rows.findLast(row => row.role === 'assistant')
        pending = findPendingHitl(messages)
        // A turn that ends on a card still waits on its request: a summary saved as answered would
        // tell the model, once the card is answered, that the work is already done.
        if (state.inRunSummary && !pending) {
            const requestRow = (await state.appendP.catch(() => undefined)) ?? undefined
            await keepInRunSummary(state.agent.id, sessionId, state.inRunSummary, requestRow).catch(err => logger.warn({ err, agent: state.agent.id, session: sessionId }, 'keeping the summary of the run failed'))
        }
        const sidecar = await storeSwitches(rows)
        // A turn that ends on a card ignores the replies: the card already says how to answer.
        const replies = state.quickReplies?.()
        if (replies && answerRow && !pending) sidecar.set(answerRow.id, [...(sidecar.get(answerRow.id) ?? []), quickRepliesCall(replies)])
        await writeSidecar(sidecar)
        // A check-in's thread holds its read-only prompt: a reply in the thread it opened starts
        // a new one, on the chat's brief.
        if (providerRuntime(state.provider).keepsThread) await (readOnly ? Promise.resolve(forgetCliThread(state.agent.id, sessionId)) : keepCliThread()).catch(() => forgetCliThread(state.agent.id, sessionId))
        await settleSuccess(settlement)
        await touchSession(state.agent.id, sessionId).catch(failed('touching the session'))
        // A conversation someone may come back to, and that the run did not just summarise itself.
        if (state.compactWhenIdle && !pending && !readOnly && trigger.source === 'chat' && !cachesBriefly(trigger) && !state.inRunSummary && !state.agent.config.ephemeral && state.lastContextTokens >= COMPACTION_IDLE_MIN_TOKENS) armIdleCompaction(state.agent.id, sessionId, state.compactWhenIdle)
        // A turn that only set an emoji says so in the notification and the list of coworkers.
        text = settlement.text.trim() ? settlement.text : (state.reactedWith ?? settlement.text)
        outcome = pending ? { kind: 'done', awaitingHuman: true } : { kind: 'done' }
    } else if (settlement.kind === 'cancelled') {
        await state.writeUnfinishedStep('cancelled')
        forgetCliThread(state.agent.id, sessionId)
        const stoppedBy = trigger.source === 'chat' && trigger.calledBy !== undefined ? 'the user or the calling coworker' : 'the user'
        await writeSidecar(await storeSwitches(await storeMessages(stoppedTurn(streamed.messages(), stoppedBy))))
        if (partialResults.length) await appendMessage(state.agent.id, sessionId, { role: 'assistant', content: partialResultsNote(partialResults) }).catch(failed('storing the partial results note'))
        await cancelRun(state.agent.id, run.id).catch(failed('cancelling the run', 'error'))
        outcome = { kind: 'cancelled' }
    } else {
        const { error, errorCode, outOfCredits } = explainRunError(settlement, { provider: state.provider, connection: state.connection }, state.spawnToken)
        const errorMessage = errorMessageOf(error)
        // Before a backup takes the turn over too: the run keeps what this attempt spent.
        await state.writeUnfinishedStep('error')
        forgetCliThread(state.agent.id, sessionId)
        logger.error({ err: errorMessage, errorCode, agent: state.agent.id, run: run.id }, 'run error')
        await applyRunErrorEffects(errorCode, { provider: state.provider, connection: state.connection, model: state.model }, settlement.error)
        // A turn that failed mid-flight still said things worth keeping; without this the user
        // loses everything the agent had already produced.
        await writeSidecar(await storeSwitches(await storeMessages(canonicalizeHitlNames(settlement.messages ?? []))))
        // A CLI turn can outlast the token it was spawned with (RER-1188): a fresh CLI on a fresh
        // token carries it on, once.
        if (errorCode === RUN_ERROR_CODES.authRenewed && !state.afterSignInRenewal && !controller.signal.aborted) {
            return handOver({ connection: state.connection, provider: state.provider, model: state.model }, { afterSignInRenewal: true })
        }
        const reason = switchReasonOf(errorCode)
        const failedOn = { connection: state.connection, provider: state.provider, model: state.model }
        const backup = reason && state.connection && !controller.signal.aborted && !runsWithoutBackups(trigger) ? await pickBackup(tried, baseAgent.config.backups, backupSearchAfter(reason, triedModels, failedOn)) : null
        // A run that carries on ends without the error the hub reads a signed-out account from.
        if (backup && reason === 'signedOut') announceSignedOut(failedOn)
        if (backup && reason) return handOver(backup, { reason })
        // No backup to take over: a plan that refills on its own is waited for rather than failed on.
        // Credits or a spend cap that ran out do not come back with the plan's window.
        const since = resume?.pausedSince ?? nowIso()
        if (errorCode === RUN_ERROR_CODES.usageLimit && !outOfCredits && state.connection && state.connection.id !== RERUN_CONNECTION_ID && !controller.signal.aborted && pausesOnLimit(trigger) && withinLimitPause(since)) pausedSince = since
        // An endpoint its owner asked to wait for (RER-1514): a routine that failed on it every attempt runs again later.
        else if (reason === 'error' && state.connection?.config.retryLater === true && !controller.signal.aborted && pausesOnPassingFailure(trigger) && withinLimitPause(since, Date.now(), 'transient')) {
            pausedSince = since
            pausedForRetry = true
        }
        await failRun(state.agent.id, run.id, errorMessage).catch(failed('failing the run', 'error'))
        outcome = { kind: 'error', error: errorMessage, errorCode }
    }
    const memoryNote = memoryNoteForTurn(state.provider, oomKillsAtStart)
    if (memoryNote && !quiet) await appendMessage(state.agent.id, sessionId, { role: 'assistant', content: memoryNote }).catch(failed('storing the memory note'))
    resolveStored()

    await setAgentStatus(state.agent.id, 'idle').catch(failed('setting the agent idle'))
    // Codex only writes its rotated token to auth.json once the CLI has exited, so the next run
    // must not be able to start before this returns. Capped rather than awaited outright: a
    // teardown that hangs used to be enough to keep the whole conversation busy forever.
    await closeOrForgetThread()
    void state.cliAuthP?.then(release => release(), () => {})
    const pause = pausedSince ? { agentId: state.agent.id, sessionId, runId: run.id, connectionIds: [...tried].filter(id => id !== RERUN_CONNECTION_ID), modelOf: state.connection ? { [state.connection.id]: state.model } : {}, override, trigger, pausedSince } : null
    const pausedUntil = pause
        ? await (pausedForRetry ? pauseForRetry({ ...pause, connectionIds: state.connection ? [state.connection.id] : pause.connectionIds }) : pauseForLimit(pause)).catch(err => {
              logger.warn({ err, agent: state.agent.id, run: run.id }, 'pausing the run failed')
              return null
          })
        : null
    if (pausedUntil) logger.info({ agent: state.agent.id, run: run.id, tried: [...tried], resumesAt: pausedUntil }, pausedForRetry ? 'endpoint failed every attempt, routine paused until it tries again' : 'subscription limit reached with no backup, run paused until a plan resets')
    // Last, not first: freeing the session claim before the transcript is written and before
    // the provider is down let a second send in on a history missing this turn.
    // What the thread held then is what the run answered: a call queued behind it lands right after.
    const endedAt = nowIso()
    unregisterRunAbort(run.id)
    resolveSettled(outcome)

    if (pending) {
        // A run waiting on a human stays "awaiting" only because no terminal event is sent.
        await emitHitlEvent(state.agent, sessionId, run.id, pending, author)
    } else {
        await emitRunTerminal({
            agentId: state.agent.id,
            sessionId,
            runId: run.id,
            trigger,
            kind: outcome.kind === 'error' ? 'error' : 'done',
            cancelled: outcome.kind === 'cancelled',
            text,
            error: outcome.error,
            errorCode: outcome.errorCode,
            usage,
            stepCount: state.steps,
            provider: state.provider,
            model: state.model,
            costMicros,
            paused: pausedUntil ? { resumesAt: pausedUntil } : undefined,
            outcome: quiet ? 'nothing_new' : undefined,
        })
        const proposed = skillProposals.at(-1)
        if (outcome.kind === 'done' && proposed) await emitSkillProposalEvent(state.agent, sessionId, run.id, proposed, author)
        // A paused run ends later, on its resume.
        if (!pausedUntil) {
            const agentName = state.agent.config.kind === 'foreman' ? FOREMAN_DISPLAY_NAME : state.agent.config.name
            void wakeCallerOnCallEnd({ agentId: state.agent.id, agentName, sessionId, trigger, outcome, text, endedAt }).catch(err => logger.warn({ err, agent: state.agent.id, session: sessionId }, 'waking the caller of a call failed'))
        }
    }

    if (outcome.kind === 'done' && !pending && !quiet && state.agent.config.selfImprovement.enabled && userText && !readOnly) {
        void curateWhenDue(state.agent, sessionId, state.runOverride).catch(e => logger.warn({ err: e }, 'curator failed'))
    }

    return outcome
}
