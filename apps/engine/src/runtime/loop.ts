import { streamText, wrapLanguageModel, type LanguageModelUsage, type ModelMessage, type StreamTextResult, type ToolSet, type UIMessageStreamWriter } from 'ai'
import { bestEffort, RERUN_CONNECTION_ID, providerSwitchEntry, RUN_ERROR_CODES, type ContextOccupancy, type ProviderSwitch, type RunErrorCode } from '@rerun/contracts'
import { applyCaching, withTailBreakpoint } from '../agents/caching.js'
import { effortProviderOptions, mergeProviderOptions, reasoningProviderOptions } from '../agents/reasoning.js'
import { billedModel, compactionThreshold, runContextWindow } from './compaction/compact.js'
import { estimateTokens, modelCharsPerToken } from './compaction/estimate.js'
import { createInRunCompactor, keepInRunSummary } from './compaction/in-run.js'
import { wholeWorkspaceState, workspaceStateUpdate } from '../agents/workspace-state.js'
import { fileAuthorOf, fileRunWrites } from '../brain/files.js'
import { pruneToolOutputs } from './compaction/prune.js'
import { canonicalHitlName, findPendingHitl, hitlStepLacksMessage, hitlTurnIsOver, isHitlToolName, type PendingHitl } from '../tools/builtin/hitl.js'
import { resolveModel, type ModelOverride, type ResolvedModel } from '../agents/providers.js'
import { providerRuntime } from '../agents/provider-registry.js'
import type { ClaudeCompaction } from '../agents/claude-context.js'
import { offersQuickReplies, quickRepliesCall, type QuickRepliesCapture } from '../agents/quick-replies-stream.js'
import { forgetCodexThread, rememberCodexThread } from '../agents/codex-threads.js'
import { toOverride, type RunModel } from '../agents/availability.js'
import { limitReached, pickBackup } from '../agents/backups.js'
import { claudeTokenOf } from '../connections/claude-token.js'
import { ensureCliAuth } from '../connections/cli-auth.js'
import { forgetCredentialRejected } from '../connections/credential-rejections.js'
import { clearPlanLimitLatch } from '../connections/plan-limits.js'
import { planLimitsReaderOf } from '../connections/plan-limit-readers.js'
import { behaviourOf } from '../agents/opencode.js'
import type { LoadedAgent } from '../agents/types.js'
import { setAgentStatus } from '../db/repos/agents.js'
import { appendMessage, deleteMessage, lastMessageId, setMessageToolCalls } from '../db/repos/messages.js'
import type { MessageRow } from '../db/schema.js'
import { bumpRunStep, cancelRun, failRun, finishRun, setRunStarter, startRun } from '../db/repos/runs.js'
import { touchSession } from '../db/repos/sessions.js'
import { settledWithin } from '../lib/abort.js'
import { logger } from '../lib/logger.js'
import { newId, nowIso } from '../lib/ids.js'
import { heldCallMiddleware } from '../tools/held-wire.js'
import { mcpWire } from '../tools/mcp-wire.js'
import { toolWire } from '../tools/tool-search.js'
import { starterOf } from './run-starter.js'
import { runsReadOnly, type PartialResult, type RunTrigger, type SkillProposalNotice } from './context.js'
import { partialResultsNote } from './partial-results.js'
import { memoryNoteForTurn, workOomKills } from './resources/monitor.js'
import { stoppedTurn } from './stopped-turn.js'
import { streamedTurn } from './streamed-turn.js'
import { toolLoopGuard } from './tool-loop.js'
import { registerRunAbort, setRunCancel, setRunProgress, unregisterRunAbort } from './run-control.js'
import { runCurator } from './curator.js'
import { repairToolCall } from './tool-repair.js'
import { acrossScreenStretches } from './screen-stretches.js'
import { stepWithScreenshots } from './screenshots.js'
import { costMicrosFrom } from './step-cost.js'
import { sendNotification } from './notify.js'
import { emitRunTerminal } from './run-events.js'
import { forgetLimitResume, pauseForLimit, pausesOnLimit, withinLimitPause, type LimitResume } from './limit-resume.js'
import { classifyFinishReason, classifyProviderError, errorMessageOf, isFailedFinish, ProviderStreamCutError } from './provider-errors.js'
import { clearBudgetLatch } from './budget-latch.js'
import { emitHitlEvent, emitSkillProposalEvent } from './run/hitl-notifications.js'
import { prepareRun } from './run/preparation.js'
import { applyRunErrorEffects, explainRunError } from './run/run-error.js'
import type { AttemptState } from './run/state.js'
import { recordStepTelemetry } from './run/step-telemetry.js'
import { continuationTurn, modelTurnText, turnContext, userTurn } from './run/turn-message.js'

// `awaitingHuman`: the turn ended on a card (a question, an approval) and the work it was for has
// not happened yet.
export type RunOutcome = { kind: 'done' | 'error' | 'cancelled'; error?: string; errorCode?: RunErrorCode | null; awaitingHuman?: boolean }

// How one provider's go at a turn ended. A turn whose subscription ran out mid-way is handed to a
// backup: the same run carries on as `next`, on another provider, in the same stream.
export type AttemptOutcome = RunOutcome | { kind: 'handover'; next: AgentRun }

export type AgentRun = {
    result: StreamTextResult<ToolSet, never>
    runId: string
    // Always resolves, exactly once, whatever the provider does, with how the whole run ended once
    // every backup it was handed to is done. Callers that need to know a run is over must await
    // this rather than `result.finishReason`, which never settles when a stream hangs.
    settled: Promise<RunOutcome>
    attempt: Promise<AttemptOutcome>
    provider: string
    model: string
    // The line the chat shows before this attempt's answer, when it runs on another model than the
    // conversation's last one.
    providerSwitch?: ProviderSwitch
    contextUsage?: () => ContextOccupancy | undefined
    quickReplies?: () => QuickRepliesCapture | undefined
}

// What a backup takes over from the attempt that hit the limit: the run's abort controller and
// session claim, the subscriptions already tried, and the switch lines not yet stored with a message.
type Handover = { controller: AbortController; tried: Set<string>; to: RunModel; change: ProviderSwitch; unstored: ProviderSwitch[]; steps: number }

export type { RunTrigger }

// A provider teardown that hangs must not hold the run open: the row, the hub event and the session
// claim all matter more than a clean CLI exit.
const CLOSE_TIMEOUT_MS = 15_000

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

export async function runAgent(agent: LoadedAgent, sessionId: string, userText: string, override?: ModelOverride, writer?: UIMessageStreamWriter, runId?: string, trigger: RunTrigger = { source: 'chat' }, resume?: LimitResume): Promise<AgentRun> {
    return runTurn(agent, sessionId, userText, override, writer, runId, trigger, undefined, resume)
}

// How a turn ends. Everything terminal about a run is expressed as one of these three and handed to
// `settle`, which is the single place that writes the row, frees the session and tells the hub.
type Settlement =
    | { kind: 'done'; text: string; usage: LanguageModelUsage | undefined; costMicros: number | null; messages: ModelMessage[] }
    | { kind: 'error'; error: unknown; errorCode?: RunErrorCode | null; messages?: ModelMessage[] }
    | { kind: 'cancelled' }

async function runTurn(baseAgent: LoadedAgent, sessionId: string, userText: string, override: ModelOverride | undefined, writer: UIMessageStreamWriter | undefined, runId: string | undefined, trigger: RunTrigger, handover: Handover | undefined, resume?: LimitResume): Promise<AgentRun> {
    // The run row and its abort controller exist before any preparation step can throw: for chat
    // and headless callers the row was already inserted, and a throw in `resolveRunModel` or the
    // tool/MCP setup would otherwise leave it `running` forever with no terminal event for the hub.
    const startedAt = Date.now()
    const run = runId ? { id: runId } : await startRun(baseAgent.id, sessionId)
    // A backup taking over and a run back from its pause carry on a turn already stored.
    const continuing = handover !== undefined || resume !== undefined
    const liftedPause = continuing
        ? false
        : await forgetLimitResume(baseAgent.id, sessionId).catch(err => {
              logger.warn({ err, agent: baseAgent.id, session: sessionId }, 'lifting the paused run failed')
              return false
          })
    if (!handover) {
        const starter = starterOf(trigger)
        await setRunStarter(baseAgent.id, run.id, starter).catch(err => logger.warn({ err }, 'run starter not recorded'))
        // A check-in announces nothing of its own: it speaks through settleCheckin, or not at all.
        const started = trigger.source === 'checkin' ? Promise.resolve() : sendNotification({ event: 'agent.run.started', kind: 'info', agentId: baseAgent.id, sessionId, runId: run.id, message: starter.kind, metadata: { starter }, source: trigger.source }).then(() => {}, () => {})
        // The hub lifts the pause on this start: it has to land before this run, if it pauses again, says so.
        if (resume || liftedPause) await started
    }
    const controller = handover?.controller ?? registerRunAbort(run.id, baseAgent.id, { chain: trigger.source === 'chat' ? trigger.calledBy?.chain : undefined })
    // Its own signal rather than the run's: a turn handed over to a backup goes on in the same run.
    const attempt = new AbortController()
    const attemptSignal = AbortSignal.any([controller.signal, attempt.signal])
    const author = trigger.source === 'chat' ? trigger.author : undefined
    const readOnly = runsReadOnly(trigger)
    const tried = handover?.tried ?? new Set<string>()

    // An effort picked for the turn (a routine's, a trigger's, a chat pick) follows it to a backup,
    // where `runEffort` brings it down to what that model takes.
    const onBackup = (to: RunModel): ModelOverride => ({ ...toOverride(to), effort: override?.effort })

    const opening = handover?.to ?? baseAgent.resolved
    const state: AttemptState = {
        agent: baseAgent,
        runOverride: handover ? onBackup(handover.to) : override,
        connection: opening.connection,
        provider: opening.provider,
        model: opening.model,
        providerSwitch: handover?.change,
        unstoredSwitches: [...(handover?.unstored ?? []), ...(handover ? [handover.change] : [])],
        closeTools: async () => {},
        closeModel: async () => {},
        closeRelays: async () => {},
        appendP: Promise.resolve(),
        inRunSummary: undefined,
        contextUsage: undefined,
        quickReplies: undefined,
        cliAuthP: undefined,
        spawnToken: undefined,
        codexThreadId: undefined,
        steps: handover?.steps ?? 0,
        settled: false,
    }
    const partialResults: PartialResult[] = []
    const skillProposals: SkillProposalNotice[] = []
    const streamed = streamedTurn()
    setRunProgress(run.id, () => streamed.messages())
    const oomKillsAtStart = workOomKills()

    // The end of a run writes what the user will read back and what says the run is over: a write
    // that fails there leaves an answer missing or a run `running` until the next boot, so it is
    // never dropped without a line.
    const failed =
        (what: string, level: 'warn' | 'error' = 'warn') =>
        (err: unknown): undefined => {
            logger[level]({ err, agent: state.agent.id, run: run.id, session: sessionId }, `${what} failed`)
            return undefined
        }

    // The CLI process owns the bridged MCP server that calls back into `tools`, so it goes down
    // first. Codex's own token refresh only lands in auth.json once it has exited, hence the sync
    // last. Every teardown path below funnels through this.
    const close = async (): Promise<void> => {
        await state.closeModel().catch(err => logger.warn({ err, agent: state.agent.id }, 'close model failed'))
        await state.closeRelays().catch(err => logger.warn({ err, agent: state.agent.id }, 'close mcp relays failed'))
        await state.closeTools().catch(err => logger.warn({ err, agent: state.agent.id }, 'close tools failed'))
        const runtime = providerRuntime(state.provider)
        if (runtime.syncAuthAfterExit) await runtime.syncAuthAfterExit(state.connection).catch(failed('syncing the codex sign-in'))
        if (runtime.refreshPlanLimitsAfterRun) runtime.refreshPlanLimitsAfterRun(state.connection, startedAt)
        else void planLimitsReaderOf(state.provider)?.refresh(state.connection)
    }

    const teardown = async (closing: () => Promise<void>): Promise<boolean> => {
        const closedInTime = await settledWithin(closing(), CLOSE_TIMEOUT_MS)
        if (!closedInTime) logger.warn({ agent: state.agent.id, run: run.id, provider: state.provider }, 'run teardown timed out')
        return closedInTime
    }
    const closeSafely = (): Promise<boolean> => teardown(close)

    let resolveSettled!: (outcome: AttemptOutcome) => void
    const settledPromise = new Promise<AttemptOutcome>(resolve => {
        resolveSettled = resolve
    })

    let resolveStored!: () => void
    const storedPromise = new Promise<void>(resolve => {
        resolveStored = resolve
    })

    const storeMessages = async (messages: ModelMessage[]): Promise<MessageRow[]> => {
        const rows: MessageRow[] = []
        for (const message of messages) {
            const row = await appendMessage(state.agent.id, sessionId, message).catch(failed(`storing the ${message.role} message`, 'error'))
            if (row) rows.push(row)
        }
        // The turn is in the transcript now: a side question asked before the run lets go of the
        // session would otherwise read it twice.
        setRunProgress(run.id, () => [])
        return rows
    }

    // Each switch line this attempt opened with sits beside its first answer, where a reload puts it
    // back. With nothing written, they wait for the next message the run stores.
    const storeSwitches = async (rows: MessageRow[]): Promise<Map<string, unknown[]>> => {
        const sidecar = new Map<string, unknown[]>()
        const first = rows.find(row => row.role === 'assistant')
        if (first && state.unstoredSwitches.length) sidecar.set(first.id, state.unstoredSwitches.splice(0).map(providerSwitchEntry))
        return sidecar
    }
    const writeSidecar = async (sidecar: Map<string, unknown[]>): Promise<void> => {
        for (const [rowId, calls] of sidecar) await setMessageToolCalls(state.agent.id, rowId, calls).catch(failed('storing the calls beside a message'))
    }

    // An app-server still up holds its thread's writer lock: resuming it would be refused.
    const closeOrForgetThread = async (): Promise<void> => {
        if (!(await closeSafely()) && providerRuntime(state.provider).keepsThread) forgetCodexThread(state.agent.id, sessionId)
    }

    // The subscription is out and a backup is free: the run goes on there instead of failing. The
    // session stays claimed and the run stays open, so nothing can slip in between the two.
    const handOver = async (to: RunModel): Promise<AttemptOutcome> => {
        resolveStored()
        await closeOrForgetThread()
        void state.cliAuthP?.then(release => release(), () => {})
        const from = { connection: state.connection, provider: state.provider, model: state.model }
        const change = limitReached(from, to)
        logger.warn({ agent: state.agent.id, run: run.id, from: `${state.connection?.id}:${state.model}`, to: `${to.connection?.id}:${to.model}` }, 'subscription limit reached, handing the turn to a backup')
        let outcome: AttemptOutcome
        try {
            const next = await runTurn(baseAgent, sessionId, userText, override, writer, run.id, trigger, { controller, tried, to, change, unstored: state.unstoredSwitches, steps: state.steps }, resume)
            outcome = { kind: 'handover', next }
        } catch (err) {
            // The backup's own preparation failed and already closed the run, row and event included.
            outcome = { kind: 'error', error: errorMessageOf(err), errorCode: null }
        }
        resolveSettled(outcome)
        return outcome
    }

    const endRun = async (settlement: Settlement): Promise<AttemptOutcome> => {
        await state.appendP.catch(() => {})
        if (!readOnly) await fileRunWrites({ agentId: state.agent.id, author: fileAuthorOf(state.agent.config.name, trigger.source === 'schedule' ? trigger.name : undefined), sinceMs: startedAt })

        let outcome: RunOutcome
        let pending: PendingHitl | null = null
        let text: string | undefined
        let usage: LanguageModelUsage | undefined
        let costMicros: number | null = null
        let pausedSince: string | null = null

        if (settlement.kind === 'done') {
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
            if (providerRuntime(state.provider).billsRerunCredit) clearBudgetLatch()
            // A check-in's thread holds its read-only prompt: a reply in the thread it opened starts
            // a new one, on the chat's brief.
            if (providerRuntime(state.provider).keepsThread) await (readOnly ? Promise.resolve(forgetCodexThread(state.agent.id, sessionId)) : keepCodexThread()).catch(() => forgetCodexThread(state.agent.id, sessionId))
            await finishRun(state.agent.id, run.id, settlement.usage, state.steps, settlement.costMicros, state.contextUsage?.()).catch(failed('finishing the run', 'error'))
            await touchSession(state.agent.id, sessionId).catch(failed('touching the session'))
            text = settlement.text
            usage = settlement.usage
            costMicros = settlement.costMicros
            if (state.connection) {
                forgetCredentialRejected(state.connection.id)
                clearPlanLimitLatch(state.connection.id)
            }
            outcome = pending ? { kind: 'done', awaitingHuman: true } : { kind: 'done' }
        } else if (settlement.kind === 'cancelled') {
            forgetCodexThread(state.agent.id, sessionId)
            const stoppedBy = trigger.source === 'chat' && trigger.calledBy !== undefined ? 'the user or the calling coworker' : 'the user'
            await writeSidecar(await storeSwitches(await storeMessages(stoppedTurn(streamed.messages(), stoppedBy))))
            if (partialResults.length) await appendMessage(state.agent.id, sessionId, { role: 'assistant', content: partialResultsNote(partialResults) }).catch(failed('storing the partial results note'))
            await cancelRun(state.agent.id, run.id).catch(failed('cancelling the run', 'error'))
            outcome = { kind: 'cancelled' }
        } else {
            const { error, errorCode, outOfCredits } = explainRunError(settlement, { provider: state.provider, connection: state.connection }, state.spawnToken)
            const errorMessage = errorMessageOf(error)
            forgetCodexThread(state.agent.id, sessionId)
            logger.error({ err: errorMessage, errorCode, agent: state.agent.id, run: run.id }, 'run error')
            await applyRunErrorEffects(errorCode, { provider: state.provider, connection: state.connection, model: state.model })
            // A turn that failed mid-flight still said things worth keeping; without this the user
            // loses everything the agent had already produced.
            await writeSidecar(await storeSwitches(await storeMessages(canonicalizeHitlNames(settlement.messages ?? []))))
            const backup = errorCode === RUN_ERROR_CODES.usageLimit && state.connection && !controller.signal.aborted ? await pickBackup(tried, baseAgent.config.backups) : null
            if (backup) return handOver(backup)
            // No backup to take over: a plan that refills on its own is waited for rather than failed on.
            // Credits or a spend cap that ran out do not come back with the plan's window.
            const since = resume?.pausedSince ?? nowIso()
            if (errorCode === RUN_ERROR_CODES.usageLimit && !outOfCredits && state.connection && state.connection.id !== RERUN_CONNECTION_ID && !controller.signal.aborted && pausesOnLimit(trigger) && withinLimitPause(since)) pausedSince = since
            await failRun(state.agent.id, run.id, errorMessage).catch(failed('failing the run', 'error'))
            outcome = { kind: 'error', error: errorMessage, errorCode }
        }
        const memoryNote = memoryNoteForTurn(state.provider, oomKillsAtStart)
        if (memoryNote) await appendMessage(state.agent.id, sessionId, { role: 'assistant', content: memoryNote }).catch(failed('storing the memory note'))
        resolveStored()

        await setAgentStatus(state.agent.id, 'idle').catch(failed('setting the agent idle'))
        // Codex only writes its rotated token to auth.json once the CLI has exited, so the next run
        // must not be able to start before this returns. Capped rather than awaited outright: a
        // teardown that hangs used to be enough to keep the whole conversation busy forever.
        await closeOrForgetThread()
        void state.cliAuthP?.then(release => release(), () => {})
        const pausedUntil = pausedSince
            ? await pauseForLimit({ agentId: state.agent.id, sessionId, runId: run.id, connectionIds: [...tried].filter(id => id !== RERUN_CONNECTION_ID), override, trigger, pausedSince }).catch(err => {
                  logger.warn({ err, agent: state.agent.id, run: run.id }, 'pausing the run on the plan limit failed')
                  return null
              })
            : null
        if (pausedUntil) logger.info({ agent: state.agent.id, run: run.id, tried: [...tried], resumesAt: pausedUntil }, 'subscription limit reached with no backup, run paused until a plan resets')
        // Last, not first: freeing the session claim before the transcript is written and before
        // the provider is down let a second send in on a history missing this turn.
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
            })
            const proposed = skillProposals.at(-1)
            if (outcome.kind === 'done' && proposed) await emitSkillProposalEvent(state.agent, sessionId, run.id, proposed, author)
        }

        if (outcome.kind === 'done' && !pending && state.agent.config.selfImprovement.enabled && userText && !readOnly) {
            void runCurator(state.agent, sessionId, userText, text ?? '', state.runOverride).catch(e => logger.warn({ err: e }, 'curator failed'))
        }

        return outcome
    }

    // The one and only terminal path of a run. `streamText` gives no guarantee that `onFinish` or
    // `onError` is ever called -- a CLI provider that wedges on an expired token simply stops
    // streaming -- so every way a turn can end funnels here, and the guard makes a second arrival
    // a no-op instead of a duplicate row write and a duplicate hub event.
    const settle = async (settlement: Settlement): Promise<AttemptOutcome> => {
        if (state.settled) return settledPromise
        state.settled = true
        // An error part does not end `streamText`: it would go on calling the model and the tools of a
        // run Stop no longer reaches.
        if (settlement.kind === 'error') attempt.abort()
        // Stop waits on the transcript: an end that fails on the way must still let it through.
        return endRun(settlement).finally(resolveStored)
    }

    // The thread is only worth resuming once it holds the same turns as the session: the marker is
    // the last message written, so anything appended after this turn sends the next one to a new thread.
    const keepCodexThread = async (): Promise<void> => {
        const throughMessageId = state.codexThreadId ? await lastMessageId(state.agent.id, sessionId) : undefined
        if (!state.codexThreadId || !throughMessageId) return forgetCodexThread(state.agent.id, sessionId)
        rememberCodexThread(state.agent.id, sessionId, { threadId: state.codexThreadId, connectionId: state.connection?.id ?? RERUN_CONNECTION_ID, throughMessageId })
    }

    // Stop has to be able to end a run the provider refuses to end: codex ignores the abort signal
    // until its turn has started, which is exactly the state an expired token leaves it in.
    setRunCancel(run.id, () => {
        void settle({ kind: 'cancelled' }).catch(err => logger.warn({ err, agent: state.agent.id, run: run.id }, 'run cancel failed'))
        return storedPromise
    })

    try {
        const prepared = await prepareRun(state, { baseAgent, sessionId, runId: run.id, userText, override, trigger, author, writer, handedTo: handover?.to, continuing, readOnly, tried, attemptSignal, partialResults, skillProposals, onBackup })
        const { ctx, effort, system, sentSystem, systemText, stateInSystem, shared, tools, heldBackMcp, heldBackTools, sentNames, sentTools, toolChars, repeatId, history, recall, mcpServers, resumeThreadId } = prepared
        const { agent, connection, provider, model } = state
        const runtime = providerRuntime(provider)

        // The turn is stored as it is sent, its context part included: the history the next turn
        // replays is then byte for byte the prompt the provider already cached. Two rewrites stay out
        // of the row and are put back on replay: the signature of a shared conversation
        // (`signHistoryMessage`) and the voice marker turned into prose (`voiceMessageForModel`).
        const stateUpdate = stateInSystem ? '' : workspaceStateUpdate(system.volatile, history)
        const context = turnContext({ recall, stateUpdate, shared, author, memberInstructions: shared ? '' : await prepared.memberInstructionsP, trigger, timezone: agent.config.timezone })
        if (!continuing) {
            const replaced = repeatId ? deleteMessage(agent.id, repeatId).catch(err => logger.warn({ err, agent: agent.id, session: sessionId }, 'dropping the unanswered repeat failed')) : Promise.resolve()
            state.appendP = replaced.then(() => appendMessage(agent.id, sessionId, userTurn(userText, context), author))
            state.appendP.catch(err => logger.error({ err, agent: agent.id }, 'append user message failed'))
        }
        ctx.userTurnStored = state.appendP.catch(() => {})

        const turnMessages: ModelMessage[] = continuing ? continuationTurn(history) : [...history, userTurn(modelTurnText(userText, shared, author), context)]

        const cached = applyCaching(provider, { system: sentSystem, messages: turnMessages, sessionId, model, ttl: agent.promptCacheTtl })
        const compactStep = createInRunCompactor(ctx, { system: systemText, toolChars, override: state.runOverride, initialMessages: cached.messages, workspaceState: stateInSystem ? undefined : wholeWorkspaceState(system.volatile), onSummary: summary => (state.inRunSummary = summary) })
        logger.debug({ agent: agent.id, provider, prepMs: Date.now() - prepared.preparedSince }, 'run prep done')

        state.spawnToken = claudeTokenOf(connection)
        let cliCompactionId = newId()
        const onClaudeCompaction = (compaction: ClaudeCompaction): void => {
            if (compaction.status === 'running') cliCompactionId = newId()
            writer?.write({ type: 'data-compaction', id: cliCompactionId, data: compaction })
            if (compaction.status === 'done') logger.info({ agent: agent.id, session: sessionId, run: run.id, tokensRecovered: compaction.tokensRecovered }, 'context compacted by the CLI')
        }
        const wires = [...(heldBackMcp ? [mcpWire(heldBackMcp)] : []), ...(heldBackTools ? [toolWire(heldBackTools)] : [])]
        const heldCalls = wires.length > 0 ? heldCallMiddleware(wires) : null
        // A CLI is handed its tools through a bridge: only the ones sent, the rest run through the call tool.
        // The calls are renamed on each session, under the stretches of a CLI: those read a card held back
        // under its own name, and stop on it.
        const openModel = (): ResolvedModel => {
            const opened = resolveModel(agent, state.runOverride, sentTools, mcpServers, { system: systemText, screenshots: id => ctx.screenshots?.get(id), sessionId, readOnly, effort, onClaudeCompaction })
            return heldCalls ? { ...opened, model: wrapLanguageModel({ model: opened.model, middleware: heldCalls }) } : opened
        }
        const resolvedModel =
            runtime.cli && ctx.screenBudget
                ? acrossScreenStretches(openModel, {
                      budget: ctx.screenBudget,
                      signal: attemptSignal,
                      teardown,
                      betweenStretches: async () => {
                          logger.info({ agent: agent.id, run: run.id, provider }, 'screenshots of the stretch used up, carrying on in a new session')
                          if (runtime.syncAuthAfterExit) await runtime.syncAuthAfterExit(connection).catch(failed('syncing the codex sign-in'))
                          await state.cliAuthP?.then(release => release())
                          if (state.settled) return
                          state.cliAuthP = ensureCliAuth(provider, connection)
                          await state.cliAuthP
                          state.spawnToken = claudeTokenOf(connection)
                      },
                      fit: work => {
                          const contextWindow = runContextWindow(model, provider, connection)
                          const whole = [...cached.messages, ...work]
                          if (!contextWindow || estimateTokens(whole, systemText, toolChars, modelCharsPerToken(billedModel(provider, model))) < compactionThreshold(contextWindow, provider, model)) return work
                          return pruneToolOutputs(work, work.length).messages
                      },
                  })
                : openModel()
        state.closeModel = resolvedModel.close
        state.contextUsage = resolvedModel.contextUsage
        // Cut out of the text whoever wrote it; only a coworker that offers replies gets the buttons.
        if (offersQuickReplies(agent.config)) state.quickReplies = resolvedModel.quickReplies

        const toolLoop = toolLoopGuard(loop => bestEffort(settle({ kind: 'error', error: loop, errorCode: null, messages: streamed.messages() }), 'tool loop stop failed', { agent: agent.id, run: run.id }), { agent: agent.id, run: run.id, provider, model })
        let lastStepAt = Date.now()
        let runCostMicros: number | null = null
        const result = streamText({
            model: resolvedModel.model,
            system: cached.system,
            messages: cached.messages,
            providerOptions: mergeProviderOptions(mergeProviderOptions(mergeProviderOptions(cached.providerOptions, reasoningProviderOptions(provider, model)), effortProviderOptions(provider, effort)), resumeThreadId ? { 'codex-app-server': { threadId: resumeThreadId } } : undefined),
            tools,
            activeTools: sentNames,
            abortSignal: attemptSignal,
            experimental_repairToolCall: repairToolCall,
            stopWhen: ({ steps }) => hitlTurnIsOver(steps, runtime.cli),
            // The step that writes the message a bare card is missing gets no tool: `toolChoice`
            // rather than an empty `activeTools`, since Anthropic refuses a transcript holding
            // tool_use blocks when the request defines no tool.
            // A long run is compacted between two steps, before the screenshots are put back in: a
            // summarised step has no screenshot left to show.
            prepareStep: async ({ messages, steps, stepNumber }) => {
                const base = (await compactStep?.({ messages, steps, stepNumber })) ?? messages
                const step = stepWithScreenshots(base, ctx.screenshots, provider, model, connection)
                const shown = step.messages ?? base
                const sent = behaviourOf(provider, model) === 'anthropic' ? withTailBreakpoint(shown, agent.promptCacheTtl) : shown
                return {
                    ...(sent !== messages ? { messages: sent } : {}),
                    ...(!runtime.cli && hitlStepLacksMessage(steps) ? { toolChoice: 'none' as const } : {}),
                }
            },
            onChunk: ({ chunk }) => {
                streamed.add(chunk)
                toolLoop.seen(chunk)
            },
            experimental_onToolCallFinish: event => toolLoop.onToolCallFinish(event),
            onStepFinish: async step => {
                streamed.stepFinished(step.response.messages)
                state.steps += 1
                const now = Date.now()
                const durationMs = now - lastStepAt
                lastStepAt = now
                const stepCostMicros = costMicrosFrom(step.providerMetadata)
                if (stepCostMicros !== null) runCostMicros = (runCostMicros ?? 0) + stepCostMicros
                await bumpRunStep(agent.id, run.id, state.steps).catch(err => logger.warn({ err, agent: agent.id, run: run.id }, 'bumping the run step failed'))
                await recordStepTelemetry({ agentId: agent.id, sessionId, runId: run.id, provider, model, stepNumber: state.steps, durationMs, costMicros: stepCostMicros }, step).catch(err => logger.warn({ err, agent: agent.id }, 'record step telemetry failed'))
            },
            onError: async ({ error }) => {
                if (controller.signal.aborted) {
                    await settle({ kind: 'cancelled' })
                    return
                }
                await settle({ kind: 'error', error, errorCode: classifyProviderError(provider, error), messages: streamed.messages() })
            },
            // The only callback the SDK runs when the abort lands before the first step: without it
            // a run stopped early would never write its terminal row.
            onAbort: async () => {
                await settle({ kind: 'cancelled' })
            },
            // `totalUsage`, not `usage`: the latter is the last step alone, and a run that called
            // tools paid every step before it.
            onFinish: async ({ response, totalUsage, text, providerMetadata, finishReason, rawFinishReason }) => {
                if (controller.signal.aborted) {
                    await settle({ kind: 'cancelled' })
                    return
                }
                logger.info({ agent: agent.id, provider, cachedInputTokens: totalUsage.cachedInputTokens, costMicros: runCostMicros, toolsSent: Object.keys(sentTools).length, toolChars, anthropic: providerMetadata?.anthropic }, 'run usage')
                const threadId = providerMetadata?.['codex-app-server']?.threadId
                if (typeof threadId === 'string') state.codexThreadId = threadId
                // A CLI provider reports a spent subscription or a blown context as a plain finish,
                // not as an error. Taken at face value it stores an empty turn as a success and the
                // reason the agent said nothing is lost.
                if (isFailedFinish(finishReason, rawFinishReason)) {
                    const errorCode = classifyFinishReason(finishReason, rawFinishReason)
                    await settle({
                        kind: 'error',
                        error: errorCode === RUN_ERROR_CODES.streamIncomplete ? new ProviderStreamCutError() : new Error(rawFinishReason ?? finishReason),
                        errorCode,
                        messages: response.messages,
                    })
                    return
                }
                const stepsCostMicros = runCostMicros ?? costMicrosFrom(providerMetadata)
                const costMicros = ctx.compactionCostMicros === undefined ? stepsCostMicros : (stepsCostMicros ?? 0) + ctx.compactionCostMicros
                await settle({ kind: 'done', text, usage: totalUsage, costMicros, messages: response.messages })
            },
        })

        // Drains the stream so the run advances with no HTTP consumer attached, and closes the run
        // when the provider ends the turn without ever reaching a callback. `teeStream` hands out a
        // fresh branch on every access, so this takes nothing away from `toUIMessageStream`.
        void (async () => {
            let drainError: unknown
            await result.consumeStream({
                onError: error => {
                    drainError = error
                },
            })
            await settle(
                controller.signal.aborted
                    ? { kind: 'cancelled' }
                    : {
                          kind: 'error',
                          error: drainError ?? new ProviderStreamCutError(),
                          errorCode: drainError ? classifyProviderError(provider, drainError) : RUN_ERROR_CODES.streamIncomplete,
                          messages: streamed.messages(),
                      },
            )
        })().catch(err => logger.warn({ err, agent: agent.id, run: run.id }, 'run drain failed'))

        const settledRun = settledPromise.then(outcome => (outcome.kind === 'handover' ? outcome.next.settled : outcome))
        return { result, runId: run.id, settled: settledRun, attempt: settledPromise, provider, model, providerSwitch: state.providerSwitch, contextUsage: state.contextUsage, quickReplies: state.quickReplies }
    } catch (err) {
        // Everything past `streamText` is handled by its own callbacks: the `return` above makes
        // this catch unreachable once the stream has started, so a run is closed exactly once.
        if (controller.signal.aborted) {
            await settle({ kind: 'cancelled' })
            throw err
        }
        await settle({ kind: 'error', error: err, errorCode: classifyProviderError(state.provider, err) })
        throw err
    }
}
