import { streamText, wrapLanguageModel, type ModelMessage, type StreamTextResult, type ToolSet, type UIMessageStreamWriter } from 'ai'
import { bestEffort, RERUN_CONNECTION_ID, providerSwitchEntry, routeEntry, RUN_ERROR_CODES, type ContextOccupancy, type ProviderSwitch, type RouteChoice, type RunErrorCode } from '@rerun/contracts'
import { applyCaching, withTailBreakpoint } from '../agents/caching.js'
import { mergeProviderOptions, requestProviderOptions } from '../agents/reasoning.js'
import { billedModel, compactionThreshold, runContextWindow } from './compaction/compact.js'
import { estimateTokens, modelCharsPerToken } from './compaction/estimate.js'
import { createInRunCompactor } from './compaction/in-run.js'
import { cancelIdleCompaction, idleCompactionSettled } from './idle-compaction.js'
import { forgetPageReads } from '../tools/builtin/page-reads.js'
import type { LastCall } from './compaction/summary-from-cache.js'
import { wholeWorkspaceState, workspaceStateUpdate } from '../agents/workspace-state.js'
import { pruneToolOutputs } from './compaction/prune.js'
import { hitlStepLacksMessage, hitlTurnIsOver } from '../tools/builtin/hitl.js'
import { resolveModel, type ModelOverride, type ResolvedModel } from '../agents/providers.js'
import { providerRuntime } from '../agents/provider-registry.js'
import type { ClaudeCompaction } from '../agents/claude-context.js'
import { offersQuickReplies, type QuickRepliesCapture } from '../agents/quick-replies-stream.js'
import { cliThreadIdOf, forgetCliThread, rememberCliThread, resumeThreadOptions } from '../agents/cli-threads.js'
import { toOverride, withCarriedEffort, type RunModel } from '../agents/availability.js'
import { switchedTo, type SwitchReason } from '../agents/backups.js'
import { routeTurn } from '../agents/routing.js'
import { claudeTokenOf } from '../connections/claude-token.js'
import { ensureCliAuth } from '../connections/cli-auth.js'
import { planLimitsReaderOf } from '../connections/plan-limit-readers.js'
import { behaviourOf } from '../agents/opencode.js'
import type { LoadedAgent } from '../agents/types.js'
import { appendMessage, deleteMessage, lastMessageId, setMessageToolCalls } from '../db/repos/messages.js'
import type { MessageRow } from '../db/schema.js'
import { bumpRunStep, setRunStarter, startRun } from '../db/repos/runs.js'
import { clearSessionRoute } from '../db/repos/sessions.js'
import { settledWithin } from '../lib/abort.js'
import { logger } from '../lib/logger.js'
import { callSessionFor, callToolsKey, closeCallsOfSession, type CallSession } from './call/call-session.js'
import { callTimingMiddleware } from './call/call-timing.js'
import { newId } from '../lib/ids.js'
import { heldToolsOf } from '../tools/tool-search.js'
import { starterOf } from './run-starter.js'
import { readsOnlyFor, runsReadOnly, type PartialResult, type RunTrigger, type SkillProposalNotice } from './context.js'
import { workOomKills } from './resources/monitor.js'
import { streamedTurn } from './streamed-turn.js'
import { toolLoopGuard } from './tool-loop.js'
import { registerRunAbort, setRunCancel, setRunProgress } from './run-control.js'
import { repairToolCall } from './tool-repair.js'
import { acrossScreenStretches } from './screen-stretches.js'
import { stepWithScreenshots } from './screenshots.js'
import { costMicrosFrom } from './step-cost.js'
import { sendNotification } from './notify.js'
import { forgetLimitResume, type LimitResume } from './limit-resume.js'
import { classifyFinishReason, classifyProviderError, errorMessageOf, isFailedFinish, ProviderStreamCutError } from './provider-errors.js'
import { prepareRun } from './run/preparation.js'
import { settleRun, type Settlement } from './run/settlement.js'
import type { AttemptState } from './run/state.js'
import { liveToolCallMiddleware, recordStepTelemetry, recordToolCall, type LiveToolCall } from './run/step-telemetry.js'
import { stepUsageOf, type TurnUsage } from './run/live-usage.js'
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
    // The line the chat shows before this attempt's answer when Smart routing just picked its route.
    route?: RouteChoice
    contextUsage?: () => ContextOccupancy | undefined
    quickReplies?: () => QuickRepliesCapture | undefined
}

// What a backup takes over from the attempt that hit the limit: the run's abort controller and
// session claim, the subscriptions already tried, and the switch lines not yet stored with a message.
// A turn picked back up on its own model after a Claude sign-in renewal has no switch line to show.
type Handover = { controller: AbortController; tried: Set<string>; triedModels: Set<string>; to: RunModel; change: ProviderSwitch | undefined; afterSignInRenewal: boolean; unstored: ProviderSwitch[]; steps: number; route: RouteChoice | undefined; unstoredRoute: RouteChoice | undefined }

export type { RunTrigger }

// A provider teardown that hangs must not hold the run open: the row, the hub event and the session
// claim all matter more than a clean CLI exit.
const CLOSE_TIMEOUT_MS = 15_000

const HANDOVER_LOG: Record<SwitchReason, string> = {
    limit: 'subscription limit reached, handing the turn to a backup',
    error: 'model failed, handing the turn to a backup',
    signedOut: 'account signed out by its provider, handing the turn to a backup',
}

// A turn tried again an account the conversation had left signed out (the retry, or an engine that
// restarted and forgot it) and found it still signed out: a line saying it was back is taken back, and
// on the backup the conversation already stood on, nothing new is said.
function stillSignedOut(unstored: ProviderSwitch[], standing: ProviderSwitch | null | undefined, from: RunModel, to: RunModel): boolean {
    const back = unstored.findIndex(change => change.kind === 'back' && change.to.connectionId === from.connection?.id)
    if (back >= 0) unstored.splice(back, 1)
    return standing?.kind === 'switch' && standing.reason === 'signedOut' && standing.from.connectionId === from.connection?.id && standing.to.connectionId === to.connection?.id
}

export async function runAgent(agent: LoadedAgent, sessionId: string, userText: string, override?: ModelOverride, writer?: UIMessageStreamWriter, runId?: string, trigger: RunTrigger = { source: 'chat' }, resume?: LimitResume): Promise<AgentRun> {
    return runTurn(readsOnlyFor(agent, trigger), sessionId, userText, override, writer, runId, trigger, undefined, resume)
}

// Smart routing picks the model of a conversation a person writes in, unless a model was asked for this
// turn: an automation's own (picked when it was saved), a peer's call, a backup or a resumed turn.
function routesTurn(trigger: RunTrigger, override: ModelOverride | undefined, handover: Handover | undefined, resume: LimitResume | undefined): boolean {
    return trigger.source === 'chat' && trigger.calledBy === undefined && !override?.connectionId && !override?.model && !handover && !resume
}

async function runTurn(baseAgent: LoadedAgent, sessionId: string, userText: string, askedOverride: ModelOverride | undefined, writer: UIMessageStreamWriter | undefined, runId: string | undefined, trigger: RunTrigger, handover: Handover | undefined, resume?: LimitResume): Promise<AgentRun> {
    // Asked alongside the start of the run: the hub answers in ~210 ms, the run row and its event take
    // about as long. Never rejects: a run that cannot be routed keeps its coworker's model. A Stop
    // during the question aborts it (see `registerRunAbort` below).
    const routing = new AbortController()
    const routedP = routesTurn(trigger, askedOverride, handover, resume)
        ? routeTurn({ agent: baseAgent, sessionId, message: userText, signal: routing.signal }).catch(err => {
              if (!routing.signal.aborted) logger.warn({ err, agent: baseAgent.id, session: sessionId }, 'routing the conversation failed')
              return null
          })
        : Promise.resolve(null)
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
        const started = trigger.source === 'checkin' ? Promise.resolve() : sendNotification({ event: 'agent.run.started', kind: 'info', agentId: baseAgent.id, sessionId, runId: run.id, message: starter.kind, metadata: { starter, ...(trigger.source === 'schedule' && !resume ? { scheduleSlug: trigger.slug, scheduleName: trigger.name, ...(trigger.inConversation ? { inConversation: true } : {}) } : {}) }, source: trigger.source }).then(() => {}, () => {})
        // The hub lifts the pause on this start: it has to land before this run, if it pauses again, says so.
        if (resume || liftedPause) await started
    }
    // Registered before the route is awaited, so a Stop sent while the hub answers finds the run.
    const controller = handover?.controller ?? registerRunAbort(run.id, baseAgent.id, { chain: trigger.source === 'chat' ? trigger.calledBy?.chain : trigger.source === 'call_end' ? trigger.chain : undefined })
    // A turn makes the summary of an idle conversation pointless, and waits for one already being
    // written; a Stop meanwhile already reaches the run.
    cancelIdleCompaction(baseAgent.id, sessionId)
    await idleCompactionSettled(baseAgent.id, sessionId)
    if (controller.signal.aborted) routing.abort()
    else controller.signal.addEventListener('abort', () => routing.abort(), { once: true })
    const routed = await routedP
    // A turn that runs off its route leaves the conversation without one: a route held from before
    // would otherwise come back mid-conversation, warm cache and all, once Smart routing is on again.
    if (!routed && !handover && !controller.signal.aborted) bestEffort(clearSessionRoute(baseAgent.id, sessionId), 'clearing the route of the conversation failed', { agent: baseAgent.id, session: sessionId })
    const override = routed?.override ?? askedOverride
    // Its own signal rather than the run's: a turn handed over to a backup goes on in the same run.
    const attempt = new AbortController()
    const attemptSignal = AbortSignal.any([controller.signal, attempt.signal])
    const author = trigger.source === 'chat' ? trigger.author : undefined
    const readOnly = runsReadOnly(trigger)
    const tried = handover?.tried ?? new Set<string>()
    const triedModels = handover?.triedModels ?? new Set<string>()

    // An effort picked for the turn (a routine's, a trigger's, a chat pick) follows it to a backup,
    // where `runEffort` brings it down to what that model takes (see `withCarriedEffort`).
    const onBackup = (to: RunModel): ModelOverride => withCarriedEffort(toOverride(to), override?.effort)

    const opening = handover?.to ?? baseAgent.resolved
    const state: AttemptState = {
        agent: baseAgent,
        runOverride: handover ? onBackup(handover.to) : override,
        connection: opening.connection,
        provider: opening.provider,
        model: opening.model,
        providerSwitch: handover?.change,
        unstoredSwitches: [...(handover?.unstored ?? []), ...(handover?.change ? [handover.change] : [])],
        route: handover ? handover.route : routed?.choice,
        unstoredRoute: handover ? handover.unstoredRoute : routed?.announce ? routed.choice : undefined,
        closeTools: async () => {},
        closeModel: async () => {},
        closeRelays: async () => {},
        appendP: Promise.resolve(),
        inRunSummary: undefined,
        contextUsage: undefined,
        quickReplies: undefined,
        cliAuthP: undefined,
        spawnToken: undefined,
        cliThreadId: undefined,
        compactWhenIdle: undefined,
        lastContextTokens: 0,
        nothingNew: false,
        steps: handover?.steps ?? 0,
        writeUnfinishedStep: async () => {},
        afterSignInRenewal: handover?.afterSignInRenewal ?? false,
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
        const route = first && state.unstoredRoute ? [routeEntry(state.unstoredRoute)] : []
        if (route.length) state.unstoredRoute = undefined
        if (first && (route.length || state.unstoredSwitches.length)) sidecar.set(first.id, [...route, ...state.unstoredSwitches.splice(0).map(providerSwitchEntry)])
        return sidecar
    }
    const writeSidecar = async (sidecar: Map<string, unknown[]>): Promise<void> => {
        for (const [rowId, calls] of sidecar) await setMessageToolCalls(state.agent.id, rowId, calls).catch(failed('storing the calls beside a message'))
    }

    // An app-server still up holds its thread's writer lock: resuming it would be refused.
    const closeOrForgetThread = async (): Promise<void> => {
        if (!(await closeSafely()) && providerRuntime(state.provider).keepsThread) forgetCliThread(state.agent.id, sessionId)
    }

    // The subscription is out or signed out, or its model failed on a passing error, and a backup is
    // free: the run goes on there instead of failing. The session stays claimed and the run stays
    // open, so nothing can slip in between the two. A turn whose Claude token was renewed under it goes
    // on the same way, on its own model, with a new CLI.
    const handOver = async (to: RunModel, { afterSignInRenewal = false, reason = 'limit' as SwitchReason } = {}): Promise<AttemptOutcome> => {
        resolveStored()
        await closeOrForgetThread()
        void state.cliAuthP?.then(release => release(), () => {})
        const from = { connection: state.connection, provider: state.provider, model: state.model }
        const change = afterSignInRenewal || (reason === 'signedOut' && stillSignedOut(state.unstoredSwitches, state.standingSwitch, from, to)) ? undefined : switchedTo(from, to, reason)
        const handing = { agent: state.agent.id, run: run.id, from: `${state.connection?.id}:${state.model}`, to: `${to.connection?.id}:${to.model}` }
        if (afterSignInRenewal) logger.warn(handing, 'claude sign-in renewed under the turn, picking it back up')
        else logger.warn({ ...handing, reason }, HANDOVER_LOG[reason])
        let outcome: AttemptOutcome
        try {
            const next = await runTurn(baseAgent, sessionId, userText, override, writer, run.id, trigger, { controller, tried, triedModels, to, change, afterSignInRenewal, unstored: state.unstoredSwitches, steps: state.steps, route: state.route, unstoredRoute: state.unstoredRoute }, resume)
            outcome = { kind: 'handover', next }
        } catch (err) {
            // The backup's own preparation failed and already closed the run, row and event included.
            outcome = { kind: 'error', error: errorMessageOf(err), errorCode: null }
        }
        resolveSettled(outcome)
        return outcome
    }

    const endRun = (settlement: Settlement): Promise<AttemptOutcome> =>
        settleRun({ state, baseAgent, sessionId, run, userText, trigger, author, readOnly, startedAt, override, resume, stepsBefore: handover?.steps ?? 0, controller, tried, triedModels, streamed, partialResults, skillProposals, oomKillsAtStart, failed, storeMessages, storeSwitches, writeSidecar, keepCliThread, closeOrForgetThread, handOver, resolveStored, resolveSettled }, settlement)

    // The one and only terminal path of a run. `streamText` gives no guarantee that `onFinish` or
    // `onError` is ever called -- a CLI provider that wedges on an expired token simply stops
    // streaming -- so every way a turn can end funnels here, and the guard makes a second arrival
    // a no-op instead of a duplicate row write and a duplicate hub event.
    let callSession: CallSession | undefined
    const settle = async (settlement: Settlement): Promise<AttemptOutcome> => {
        if (state.settled) return settledPromise
        state.settled = true
        if (settlement.kind === 'error') callSession?.retire('turn failed')
        callSession?.unbind(run.id)
        // An error part does not end `streamText`: it would go on calling the model and the tools of a
        // run Stop no longer reaches.
        if (settlement.kind === 'error') attempt.abort()
        // Stop waits on the transcript: an end that fails on the way must still let it through.
        return endRun(settlement).finally(resolveStored)
    }

    // The thread is only worth resuming once it holds the same turns as the session: the marker is
    // the last message written, so anything appended after this turn sends the next one to a new thread.
    const keepCliThread = async (): Promise<void> => {
        const throughMessageId = state.cliThreadId ? await lastMessageId(state.agent.id, sessionId) : undefined
        if (!state.cliThreadId || !throughMessageId) return forgetCliThread(state.agent.id, sessionId)
        rememberCliThread(state.agent.id, sessionId, { threadId: state.cliThreadId, connectionId: state.connection?.id ?? RERUN_CONNECTION_ID, throughMessageId })
    }

    // Stop has to be able to end a run the provider refuses to end: codex ignores the abort signal
    // until its turn has started, which is exactly the state an expired token leaves it in.
    setRunCancel(run.id, () => {
        void settle({ kind: 'cancelled' }).catch(err => logger.warn({ err, agent: state.agent.id, run: run.id }, 'run cancel failed'))
        return storedPromise
    })

    try {
        // Stopped before it began (during the routing, or a coworker being deleted): closed as cancelled.
        controller.signal.throwIfAborted()
        const prepared = await prepareRun(state, { baseAgent, sessionId, runId: run.id, userText, override, trigger, author, writer, handedTo: handover?.to, continuing, readOnly, tried, triedModels, attemptSignal, partialResults, skillProposals, onBackup })
        const { ctx, effort, system, sentSystem, systemText, stateInSystem, shared, tools, heldBackTools, sentNames, sentTools, toolChars, repeatId, history, recall, mcpServers, resumeThreadId } = prepared
        state.compactWhenIdle = prepared.compactWhenIdle
        const { agent, connection, provider, model } = state
        const runtime = providerRuntime(provider)

        // The turn is stored as it is sent, its context part included: the history the next turn
        // replays is then byte for byte the prompt the provider already cached. Two rewrites stay out
        // of the row and are put back on replay: the signature of a shared conversation
        // (`signHistoryMessage`) and the voice marker turned into prose (`voiceMessageForModel`).
        const stateUpdate = stateInSystem ? '' : workspaceStateUpdate(system.volatile, history)
        const context = turnContext({ recall, stateUpdate, shared, author, memberInstructions: shared ? '' : await prepared.memberInstructionsP, trigger, timezone: agent.config.timezone, userText, coworker: agent.config.kind !== 'foreman', quickReplies: offersQuickReplies(agent.config), privateSetup: ctx.privateSetup })
        if (!continuing) {
            const replaced = repeatId ? deleteMessage(agent.id, repeatId).catch(err => logger.warn({ err, agent: agent.id, session: sessionId }, 'dropping the unanswered repeat failed')) : Promise.resolve()
            state.appendP = replaced.then(() => appendMessage(agent.id, sessionId, userTurn(userText, context), author))
            state.appendP.catch(err => logger.error({ err, agent: agent.id }, 'append user message failed'))
        }
        ctx.userTurnStored = state.appendP.catch(() => {})

        const turnMessages: ModelMessage[] = continuing ? continuationTurn(history) : [...history, userTurn(modelTurnText(userText, shared, author), context)]

        const cached = applyCaching(provider, { system: sentSystem, messages: turnMessages, sessionId, model, ttl: agent.promptCacheTtl, cacheKey: prepared.cacheKey, connection })
        const providerOptions = mergeProviderOptions(requestProviderOptions(provider, model, effort, cached.providerOptions, connection), resumeThreadId ? resumeThreadOptions(provider, resumeThreadId) : undefined)
        // The screenshots go back in on each step, and on Anthropic the breakpoint of the tail moves with it.
        const sentMessages = (messages: ModelMessage[]): ModelMessage[] => {
            const shown = stepWithScreenshots(messages, ctx.screenshots, provider, model, connection).messages ?? messages
            return behaviourOf(provider, model, connection) === 'anthropic' ? withTailBreakpoint(shown, agent.promptCacheTtl) : shown
        }
        // Whatever replaced the earlier results (a summary of the run or of the CLI's turn, a new CLI
        // session) leaves nothing above for a note to point at: a read again comes back whole.
        const forgetEarlierReads = (): void => {
            ctx.readLedger?.clear()
            forgetPageReads(agent.id, sessionId)
        }
        // The request of the run's steps, known once the model is open below.
        const stepCall: { current?: LastCall } = {}
        const compactStep = createInRunCompactor(ctx, { system: systemText, toolChars, override: state.runOverride, initialMessages: cached.messages, workspaceState: stateInSystem ? undefined : wholeWorkspaceState(system.volatile), onSummary: summary => {
                state.inRunSummary = summary
                forgetEarlierReads()
            },
            lastCall: () => stepCall.current,
        })
        logger.debug({ agent: agent.id, provider, prepMs: Date.now() - prepared.preparedSince }, 'run prep done')
        const preparedAt = Date.now()

        state.spawnToken = claudeTokenOf(connection)
        let cliCompactionId = newId()
        const onClaudeCompaction = (compaction: ClaudeCompaction): void => {
            if (compaction.status === 'running') cliCompactionId = newId()
            writer?.write({ type: 'data-compaction', id: cliCompactionId, data: compaction })
            if (compaction.status === 'done') {
                logger.info({ agent: agent.id, session: sessionId, run: run.id, tokensRecovered: compaction.tokensRecovered }, 'context compacted by the CLI')
                forgetEarlierReads()
            }
        }
        const callTrigger = trigger.source === 'chat' ? trigger.call : undefined
        if (!callTrigger) closeCallsOfSession(agent.id, sessionId)
        callSession = callTrigger && !continuing ? callSessionFor(agent.id, callTrigger.id, { sessionId, provider, connection, model, toolsKey: callToolsKey(sentTools, mcpServers.map(server => server.name)) }) : undefined
        if (callSession) {
            await callSession.lease()
            callSession.bind({ tools: sentTools, onCompaction: onClaudeCompaction, runId: run.id, thinkingOff: callTrigger?.thinking === 'off' })
            // Codex reaches the apps' servers through relays whose addresses its kept server was given.
            if (provider === 'codex') {
                if (callSession.adoptRelays(state.closeRelays)) state.closeRelays = async () => {}
                callSession.codexTurn()
            }
        }
        const call = callSession
        const timing = callTrigger && trigger.source === 'chat' ? callTimingMiddleware({ runId: run.id, agentId: agent.id, receivedAt: trigger.receivedAt ?? preparedAt, preparedAt, call }) : null
        const { heldCalls } = prepared
        // A CLI is handed its tools through a bridge: only the ones sent, the rest run through the call tool.
        // The calls are renamed on each session, under the stretches of a CLI: those read a card held back
        // under its own name, and stop on it.
        const openModel = (): ResolvedModel => {
            const opened = resolveModel(agent, state.runOverride, sentTools, mcpServers, { system: systemText, screenshots: id => ctx.screenshots?.get(id), sessionId, readOnly, effort, onClaudeCompaction, call, runSignal: attemptSignal })
            const held = heldCalls ? { ...opened, model: wrapLanguageModel({ model: opened.model, middleware: heldCalls }) } : opened
            return timing ? { ...held, model: wrapLanguageModel({ model: held.model, middleware: timing }) } : held
        }
        const resolvedModel =
            // A call keeps one CLI for all its turns: it never starts a new one when the screenshots run out.
            runtime.cli && ctx.screenBudget && !call
                ? acrossScreenStretches(openModel, {
                      budget: ctx.screenBudget,
                      signal: attemptSignal,
                      teardown,
                      betweenStretches: async () => {
                          logger.info({ agent: agent.id, run: run.id, provider }, 'screenshots of the stretch used up, carrying on in a new session')
                          forgetEarlierReads()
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
                          if (estimateTokens(whole, systemText, toolChars, modelCharsPerToken(billedModel(provider, model))) < compactionThreshold(contextWindow, provider, model)) return work
                          return pruneToolOutputs(work, work.length).messages
                      },
                  })
                : openModel()
        state.closeModel = resolvedModel.close
        stepCall.current = { model: resolvedModel.model, system: cached.system, tools, activeTools: sentNames, providerOptions, messagesOf: sentMessages }
        state.contextUsage = resolvedModel.contextUsage
        // Cut out of the text whoever wrote it; only a coworker that offers replies gets the buttons.
        if (offersQuickReplies(agent.config)) state.quickReplies = resolvedModel.quickReplies

        const toolLoop = toolLoopGuard(loop => bestEffort(settle({ kind: 'error', error: loop, errorCode: null, messages: streamed.messages() }), 'tool loop stop failed', { agent: agent.id, run: run.id }), { agent: agent.id, run: run.id, provider, model })
        let lastStepAt = Date.now()
        let runCostMicros: number | null = null
        // A CLI runs its own tools inside one step that lasts the whole turn: each call is written as
        // its result comes back, or a run read mid-turn shows no step, no tool and no token (RER-1097).
        const liveToolCalls = new Set<string>()
        let liveToolWrites = Promise.resolve()
        const recordLiveToolCall = (call: LiveToolCall): void => {
            if (liveToolCalls.has(call.toolCallId)) return
            liveToolCalls.add(call.toolCallId)
            const stepNumber = state.steps + 1
            liveToolWrites = liveToolWrites
                .then(() => recordToolCall({ agentId: agent.id, sessionId, runId: run.id }, stepNumber, call, call))
                .catch(err => logger.warn({ err, agent: agent.id, run: run.id }, 'recording a tool call mid-turn failed'))
        }
        // The usage of a CLI turn so far: its own step is written only once the turn ends (RER-1087).
        let liveUsage: TurnUsage | undefined
        let unfinishedStepWritten = false
        const telemetryOf = (stepNumber: number, durationMs: number, costMicros: number | null) => ({ agentId: agent.id, sessionId, runId: run.id, provider, model, stepNumber, durationMs, costMicros })
        state.writeUnfinishedStep = async finishReason => {
            if (!liveUsage) return
            const usage = stepUsageOf(liveUsage)
            liveUsage = undefined
            unfinishedStepWritten = true
            state.steps += 1
            await bumpRunStep(agent.id, run.id, state.steps).catch(err => logger.warn({ err, agent: agent.id, run: run.id }, 'bumping the run step failed'))
            await liveToolWrites
            const calls = [...liveToolCalls].map(toolCallId => ({ toolCallId, toolName: '' }))
            await recordStepTelemetry(telemetryOf(state.steps, Date.now() - lastStepAt, null), { finishReason, usage, toolCalls: calls }, liveToolCalls).catch(err => logger.warn({ err, agent: agent.id }, 'record step telemetry failed'))
        }
        const result = streamText({
            model: runtime.cli ? wrapLanguageModel({ model: resolvedModel.model, middleware: liveToolCallMiddleware(recordLiveToolCall, usage => (liveUsage = usage)) }) : resolvedModel.model,
            system: cached.system,
            // A call's Claude Code already holds the conversation: from its second turn on, only the new
            // message goes. Codex resumes its thread, which already sends only the new turn.
            messages: call?.opened && provider === 'claude' ? cached.messages.slice(-1) : cached.messages,
            providerOptions,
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
                const sent = sentMessages(base)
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
                // The empty step the SDK closes after a CLI error, once the end of the run wrote the turn.
                if (unfinishedStepWritten) return
                // A CLI that failed in the middle of its turn closes it with no usage: what it reported so far stands for it.
                const stepUsage = step.usage.inputTokens === undefined && liveUsage ? stepUsageOf(liveUsage) : undefined
                liveUsage = undefined
                state.steps += 1
                state.lastContextTokens = (step.usage.inputTokens ?? 0) + (step.usage.outputTokens ?? 0)
                const now = Date.now()
                const durationMs = now - lastStepAt
                lastStepAt = now
                const stepCostMicros = costMicrosFrom(step.providerMetadata)
                if (stepCostMicros !== null) runCostMicros = (runCostMicros ?? 0) + stepCostMicros
                await bumpRunStep(agent.id, run.id, state.steps).catch(err => logger.warn({ err, agent: agent.id, run: run.id }, 'bumping the run step failed'))
                await liveToolWrites
                const recorded = stepUsage ? { finishReason: step.finishReason, text: step.text, usage: stepUsage, providerMetadata: step.providerMetadata, request: step.request, toolCalls: step.toolCalls, toolResults: step.toolResults } : step
                await recordStepTelemetry(telemetryOf(state.steps, durationMs, stepCostMicros), recorded, liveToolCalls).catch(err => logger.warn({ err, agent: agent.id }, 'record step telemetry failed'))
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
                logger.info({ agent: agent.id, provider, cachedInputTokens: totalUsage.cachedInputTokens, costMicros: runCostMicros, toolsSent: Object.keys(sentTools).length, heldTools: heldToolsOf(heldBackTools ?? []).length, toolChars, anthropic: providerMetadata?.anthropic }, 'run usage')
                const threadId = cliThreadIdOf(providerMetadata)
                if (threadId) state.cliThreadId = threadId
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
        return { result, runId: run.id, settled: settledRun, attempt: settledPromise, provider, model, providerSwitch: state.providerSwitch, route: routed?.announce ? routed.choice : undefined, contextUsage: state.contextUsage, quickReplies: state.quickReplies }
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
