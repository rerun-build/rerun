import { errorMessage, FOREMAN_AGENT_ID, FOREMAN_DISPLAY_NAME, providerSchema, reasoningEffortSchema, sleep, type Provider, type ReasoningEffort } from '@rerun/contracts'
import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { isUsable, resolveAutomationModel } from '../../agents/availability.js'
import type { ModelOverride } from '../../agents/providers.js'
import { getAgent } from '../../agents/registry.js'
import type { LoadedAgent } from '../../agents/types.js'
import { boxHasChiefOfStaff } from '../../brand/brand.js'
import { connectionsOfProvider } from '../../connections/resolve.js'
import { agentExists } from '../../agents/loader.js'
import { createSession, findCallThread, type SessionOrigin } from '../../db/repos/sessions.js'
import { newId } from '../../lib/ids.js'
import { logger } from '../../lib/logger.js'
import { CONVERSATION_GIVE_UP_MS, storedPendingHitl } from '../../runtime/conversation-free.js'
import { agentLeaving, claimSession, releaseSession } from '../../runtime/run-control.js'
import { startHeadlessRun } from '../../runtime/headless-run.js'
import { runHubToken } from '../../runtime/hub-fetch.js'
import type { AgentRun } from '../../runtime/loop.js'
import { sendNotification } from '../../runtime/notify.js'
import type { RunContext } from '../../runtime/context.js'
import type { AgentRow, SessionRow } from '../../db/schema.js'
import { beginSubRun, endSubRun, followSubRun, renderSubRunOutcome, snapshotSubRun, startHeartbeat, type SubRunProgress } from './sub-run-watch.js'

type CallProgress = SubRunProgress & { agentName: string; sessionId?: string }

// The Chief of Staff lives outside the agent index but answers a call like any coworker: under its
// fixed id, as the workspace's assistant, run with what a coworker holds (no account tools). A machine
// whose organization gave it no Chief of Staff has none to call.
export function withForeman(index: AgentRow[]): AgentRow[] {
    if (!boxHasChiefOfStaff()) return index
    return [...index, { id: FOREMAN_AGENT_ID, name: FOREMAN_DISPLAY_NAME, status: 'idle', createdAt: '' }]
}

// Every coworker on the machine but the caller and the delegates, narrowed to the ones the person
// behind the run reaches when the hub says who that is.
export function callTargetsOf(index: AgentRow[], callerId: string, callableAgentIds?: string[]): AgentRow[] {
    const callable = callableAgentIds ? new Set(callableAgentIds) : null
    return index.filter(a => a.id !== callerId && !a.name.endsWith(' delegate') && (!callable || callable.has(a.id)))
}

export function resolveTargetAgent(input: string, targets: AgentRow[]): { agent: AgentRow } | { error: string } {
    const ref = input.trim().replace(/^@/, '')
    const allowed = targets.map(t => `${t.name} (id: ${t.id})`).join(', ')
    const byId = targets.find(t => t.id === ref)
    if (byId) return { agent: byId }
    const byName = targets.filter(t => t.name.toLowerCase() === ref.toLowerCase())
    if (byName.length === 1) return { agent: byName[0] }
    if (byName.length > 1) return { error: `Ambiguous coworker name "${ref}". Use an id instead: ${byName.map(t => t.id).join(', ')}` }
    if (targets.length === 0) return { error: 'There are no other coworkers on this engine to call.' }
    return { error: `Coworker "${ref}" was not found. Available coworkers: ${allowed}` }
}

// Counted in runs, the first caller's included: a reply to the caller is one more.
export const CALL_CHAIN_MAX_COWORKERS = 5

// Coworkers that call each other with nothing to stop them run until the quota is gone (RER-409). A
// called coworker may answer the one that called it, once: past that, a coworker already in the chain
// is refused, and so is any call past the length a chain may reach.
function chainOf(ctx: RunContext, target: AgentRow): { chain: string[]; reply: boolean } | { refusal: string } {
    const calledBy = ctx.calledBy
    const chain = [...(calledBy?.chain ?? ctx.callChain ?? []), ctx.agent.id]
    const reply = calledBy?.id === target.id && !calledBy.reply
    if (ctx.callEndedFrom === target.id) return { refusal: `Coworker "${target.name}" just failed on what you sent it and cannot be called again from this run. Do that part yourself, hand it to another coworker, or tell the user what blocks it.` }
    if (chain.includes(target.id) && !reply) return { refusal: `Coworker "${target.name}" is already part of this chain of calls and cannot be called again from it. Finish the work with what you have.` }
    if (chain.length >= CALL_CHAIN_MAX_COWORKERS) return { refusal: `Coworker "${target.name}" cannot be called: this chain of calls between coworkers already reached ${CALL_CHAIN_MAX_COWORKERS} coworkers. Finish the work with what you have.` }
    return { chain, reply }
}

type CallModel = { provider?: Provider; model?: string; effort?: ReasoningEffort }

// The connection a call names: the caller's own for its provider, else the first account of the provider
// that serves the model, else its oldest (refused further on). `null`: no account of that provider.
async function askedConnectionId(ctx: RunContext, provider: Provider | undefined, model: string): Promise<string | undefined | null> {
    if (!provider || provider === ctx.provider) return ctx.agent.resolved.connection?.id
    const connections = await connectionsOfProvider(provider)
    return (connections.find(connection => isUsable(connection, model)) ?? connections[0])?.id ?? null
}

// The model one call runs the coworker on, through the routine's own resolution (`resolveAutomationModel`).
// That resolution falls back on the coworker's model when the one asked for is out of reach: here the
// call is refused instead, a caller that named a model never gets another one in silence.
async function callOverride(ctx: RunContext, callee: LoadedAgent, calledAs: string, { provider, model, effort }: CallModel): Promise<{ override: ModelOverride | undefined } | { refusal: string }> {
    if (!model) {
        if (provider) return { refusal: `${calledAs} was not called: provider only goes with a model. Name the model too, or leave both out so ${calledAs} runs on its own model.` }
        return { override: effort ? { effort } : undefined }
    }
    const connectionId = await askedConnectionId(ctx, provider, model)
    if (connectionId === null) return { refusal: `${calledAs} was not called: no ${provider} connection is plugged into this workspace. Name a model one of its connections serves, or ask the user to connect ${provider} first.` }
    const requested = { connectionId, model }
    const resolved = await resolveAutomationModel(callee, requested)
    if (resolved.model !== model || (requested.connectionId && resolved.connectionId !== requested.connectionId)) {
        return { refusal: `${calledAs} was not called: no connection of this workspace can run ${model}${provider ? ` on ${provider}` : ' on the connection you run on'}. Name a model one of its connections serves, with its provider when it is not yours, or leave model out so ${calledAs} runs on its own model.` }
    }
    return { override: effort ? { ...resolved, effort } : resolved }
}

// Why a call never reached its run: `stopReason` closes the caller's progress block, `reply` is what
// call_agent answers.
type CallNotStarted = { stopReason: string; reply: string }

const CALL_THREAD_POLL_MS = 1_000

// The thread a conversation of the caller already holds with this coworker, claimed for `runId` when it
// is free (RER-1645). `busy`: an earlier call still runs there. A thread that waits on a card for the
// person is not taken: the call would land under it and read as their answer.
async function callThreadOf(calleeId: string, origin: SessionOrigin, runId: string): Promise<{ session: SessionRow; busy: boolean } | null> {
    const session = await findCallThread(calleeId, origin)
    if (!session || (await storedPendingHitl(calleeId, session.id))) return null
    return { session, busy: claimSession(session.id, runId) !== null }
}

// `timedOut`: the thread stayed busy past the give-up delay; `card`: its run ended on a card for the
// person. The call then opens a thread of its own. `calleeGone` and `callerGone`: it starts nowhere, a
// thread opened for a deleted coworker would bring its folder back.
type ThreadClaim = 'claimed' | 'timedOut' | 'card' | 'calleeGone' | 'callerGone'

// Waits for the run in the thread to end, then claims it.
async function claimCallThread(calleeId: string, sessionId: string, runId: string, callerGone: () => boolean): Promise<ThreadClaim> {
    const deadline = Date.now() + CONVERSATION_GIVE_UP_MS
    while (claimSession(sessionId, runId)) {
        if (!agentExists(calleeId)) return 'calleeGone'
        if (callerGone()) return 'callerGone'
        if (Date.now() > deadline) return 'timedOut'
        await sleep(CALL_THREAD_POLL_MS)
    }
    // Freed by a deletion, the thread is not read: its database would come back with it.
    const gone = !agentExists(calleeId) ? 'calleeGone' : callerGone() ? 'callerGone' : null
    if (gone) {
        releaseSession(runId)
        return gone
    }
    // Unreadable, the thread is taken as free of a card: the claim is held and must not leak.
    const card = await storedPendingHitl(calleeId, sessionId).catch(err => {
        logger.warn({ agent: calleeId, sessionId, err }, 'reading the call thread for a card failed')
        return null
    })
    if (!card) return 'claimed'
    releaseSession(runId)
    return 'card'
}

// The coworker as a call runs it: its self-improvement held back, since the conversation is not its own.
function calleeOf(target: LoadedAgent): LoadedAgent {
    const config = structuredClone(target.config)
    config.selfImprovement.enabled = false
    return { ...target, config }
}

export function callAgentTools(ctx: RunContext): ToolSet {
    const targets = ctx.callTargets ?? []
    const roster = targets.map(t => `${t.name} (id: ${t.id})`).join(', ')
    return {
        call_agent: tool({
            description:
                'Send a one-shot message to another persistent coworker on this engine. Use it whenever your instructions name another coworker to contact (e.g. @someAgent), including from a scheduled task, rather than doing their part yourself. The called coworker runs with its own personality, tools and memory, in the thread this conversation already has with it: every message you send it from here carries on that thread, so set new_thread only when the message starts a subject unrelated to what you already sent it. From the General conversation, which every member shares, each call opens a thread of its own. By default the message is dispatched and you move on without waiting; set wait to true when you need the coworker\'s answer to continue. Use delegate_tasks for subtasks of your own work instead. To run the coworker on a given model for this call only (e.g. your instructions say "call X with Grok 4.7, without backups"), pass model, with provider when it is not yours, and effort if asked; backups false makes the call fail rather than move to one of its backup models. Its own conversations keep its model and backups.' +
                (roster ? ` Coworkers you can call: ${roster}.` : ''),
            inputSchema: z.object({
                agent: z.string().describe('Name or id of the target coworker, as mentioned by the user'),
                message: z.string().describe('The message to send, in the language of the person you work for, never in the language of your instructions or your notes: the coworker answers in it, and that person reads the exchange'),
                context: z.string().optional().describe('Optional background the target coworker needs'),
                wait: z.boolean().default(false).describe('Wait for the answer and return it. Default false: dispatch and move on'),
                new_thread: z.boolean().default(false).describe('True only when this message starts a subject unrelated to what this conversation already sent that coworker: it then opens a thread of its own. Default false: it carries on the thread it already has with that coworker from here'),
                provider: providerSchema.optional().describe('Provider of the model the coworker runs this call on. Only with a model, and only for a provider plugged into this box. Left out: the connection you run on.'),
                model: z.string().optional().describe("Model id the coworker runs this call on, e.g. 'grok-4.7'. Only when your instructions or the user ask for one: left out, it runs on its own model. A model no connection of the workspace serves is refused, never swapped."),
                effort: reasoningEffortSchema.optional().describe('Reasoning effort of this call, only when asked for. Left out: the effort the coworker runs its model with.'),
                backups: z.boolean().default(true).describe("Default true: if the model fails or its plan hits its limit, the call moves to the coworker's backup models. False: the call runs on that model only and fails instead."),
            }),
            execute: async ({ agent, message, context, wait, new_thread, provider, model, effort, backups }, { toolCallId, abortSignal }) => {
                const resolved = resolveTargetAgent(agent, targets)

                // The CLI bridges hand over an id that is not the model's, so the UI pairs progress
                // blocks to tool rows by order: every call emits one, before its first await.
                const progress: CallProgress = { agentName: 'agent' in resolved ? resolved.agent.name : agent, status: 'queued', steps: 0, toolCalls: 0, failures: 0, calls: [] }
                beginSubRun(progress)
                const emit = () => ctx.writer?.write({ type: 'data-call-agent', id: toolCallId, data: snapshotSubRun(progress) })
                const refuse = (reason: string) => {
                    endSubRun(progress, reason)
                    emit()
                    return reason
                }
                emit()
                if ('error' in resolved) return refuse(resolved.error)
                const link = chainOf(ctx, resolved.agent)
                if ('refusal' in link) return refuse(link.refusal)

                // The roster was read when the run started: the coworker may have been deleted since.
                const target = await getAgent(resolved.agent.id).catch(() => null)
                if (!target) return refuse(`Coworker "${resolved.agent.name}" no longer exists. Do not call it again.`)
                if (!target.config.enabled) return refuse(`Coworker "${target.config.name}" is switched off and cannot be called.`)
                // The Chief of Staff's handle is its fixed id: it is named as the roster names it.
                const calledAs = target.config.kind === 'foreman' ? resolved.agent.name : target.config.name
                const heldSelfImprovement = target.config.selfImprovement.enabled && !target.config.readOnly
                const callee = calleeOf(target)
                const asked = await callOverride(ctx, callee, calledAs, { provider, model, effort })
                if ('refusal' in asked) return refuse(asked.refusal)

                const origin = { originAgentId: ctx.agent.id, originSessionId: ctx.sessionId }
                // The member behind the calling run, or behind the chain it was called in, when one is: a
                // conversation of the Chief of Staff is the thread of one member, and the hub opens it for
                // them, and what a called coworker stops on reaches them.
                const memberId = ctx.author?.id ?? ctx.calledBy?.memberId
                const prompt = context ? `${context}\n\n---\n\n${message}` : message
                const runId = newId()
                const gone = `Coworker "${calledAs}" no longer exists. Do not call it again.`
                // The General every member shares hands each call a thread of its own: a member's request never lands
                // in the thread of another, who would get its cards, nor in their private thread with the Chief of Staff.
                const thread = new_thread || ctx.inGeneral ? null : await callThreadOf(callee.id, origin, runId)
                // A call stays committed once it is sent: only the caller's deletion drops it, as it stops a call
                // already running. The turn failing, or Stop, does not.
                const callerGone = () => agentLeaving(ctx.agent.id) || !agentExists(ctx.agent.id)

                // The conversation the call runs in, claimed for `runId` before anything else can start
                // there, so a second call never runs beside this one in the same thread. A run that never
                // starts frees it again.
                const start = async (session: SessionRow, { opened, queued = false }: { opened: boolean; queued?: boolean }): Promise<AgentRun | CallNotStarted> => {
                    let started = false
                    try {
                        if (opened) {
                            // Mirrored on the hub before the run starts: a HITL call stops the run without any
                            // completion event, so its `awaiting_*` status has nowhere to land if the session
                            // row only appears later, when someone opens the conversation.
                            await sendNotification({
                                event: 'agent.session.created',
                                kind: 'info',
                                agentId: callee.id,
                                sessionId: session.id,
                                runId: null,
                                message: `Called by ${ctx.agent.config.name}`,
                                title: session.title,
                                source: 'agent',
                                originAgentId: ctx.agent.id,
                                // A thread opened on a new subject keeps its own name: the hub names the others after the conversation they carry on.
                                ...(new_thread ? {} : { originSessionId: ctx.sessionId }),
                                ...(memberId ? { metadata: { authorId: memberId } } : {}),
                            })
                        }
                        // The round trip to the hub, or the wait for the thread, leaves time for a deletion:
                        // the coworker called may be gone, and a run started now on it would bring its folder back.
                        // Switched off meanwhile, it is not run either, and it runs as it is now.
                        const fresh = await getAgent(callee.id).catch(() => null)
                        if (!fresh) return { stopReason: gone, reply: gone }
                        if (!fresh.config.enabled) {
                            const off = `Coworker "${calledAs}" is switched off and cannot be called.`
                            return { stopReason: off, reply: off }
                        }
                        // A caller stopped meanwhile (deleted, or Stop) sets nothing off: the run would outlive it.
                        // A queued call was already sent: only the caller's deletion drops it.
                        if (queued ? callerGone() : ctx.abortSignal?.aborted) throw new Error('the call was stopped before it started')
                        // A queued call starts after call_agent answered: the caller's stream may be closed.
                        if (!queued) {
                            progress.agentName = calledAs
                            progress.sessionId = session.id
                            emit()
                        }
                        // `fullStream` tees, so following the run for the caller's progress block and
                        // publishing it to the run hub can happen side by side.
                        const run = await startHeadlessRun(calleeOf(fresh), session.id, prompt, asked.override, { source: 'chat', callableAgentIds: ctx.callableAgentIds, permissions: ctx.permissions ? [...ctx.permissions] : undefined, brainReader: ctx.brainPerson, hubToken: runHubToken(ctx.agent), privateSetup: ctx.privateSetup, calledBy: { id: ctx.agent.id, name: ctx.agent.config.name, waiting: wait, chain: link.chain, reply: link.reply, heldSelfImprovement, ...(memberId ? { memberId } : {}), ...(opened ? {} : { continued: true as const }), ...(ctx.inGeneral ? { fromGeneral: true as const } : {}) }, ...(backups === false ? { withoutBackups: true as const } : {}) }, { runId })
                        started = true
                        return run
                    } catch (err) {
                        // A run that never started emits no completion event of its own, so the session just
                        // mirrored on the hub would stay `working` forever. A thread carried on was never marked.
                        const reason = errorMessage(err)
                        if (opened) await sendNotification({
                            event: 'agent.message.completed',
                            kind: 'error',
                            agentId: callee.id,
                            sessionId: session.id,
                            runId: null,
                            message: `Message failed: ${reason}`,
                            source: 'agent',
                            metadata: { source: 'agent', status: 'error', error: reason },
                        })
                        return { stopReason: reason, reply: `(error calling ${calledAs}: ${reason})` }
                    } finally {
                        if (!started) releaseSession(runId)
                    }
                }
                const startInNewThread = async (queued = false) => {
                    const session = await createSession(callee.id, `from ${ctx.agent.config.name}: ${message.slice(0, 80)}`, origin, 'agent')
                    claimSession(session.id, runId)
                    return { session, run: await start(session, { opened: true, queued }) }
                }

                // The thread is busy with what an earlier call sent: a dispatched call waits for it in the
                // background, so the caller moves on as it always does.
                if (thread?.busy && !wait) {
                    progress.agentName = calledAs
                    progress.sessionId = thread.session.id
                    progress.status = 'dispatched'
                    emit()
                    void (async () => {
                        const claim = await claimCallThread(callee.id, thread.session.id, runId, callerGone)
                        if (claim === 'calleeGone' || claim === 'callerGone') return logger.warn({ agent: callee.id, caller: ctx.agent.id, session: thread.session.id, reason: claim }, 'queued call dropped')
                        const queued = claim === 'claimed' ? await start(thread.session, { opened: false, queued: true }) : (await startInNewThread(true)).run
                        if ('stopReason' in queued) logger.warn({ agent: callee.id, caller: ctx.agent.id, reason: queued.stopReason }, 'queued call did not start')
                    })().catch(err => logger.error({ agent: callee.id, caller: ctx.agent.id, err }, 'queued call did not start'))
                    return `Called run: runId ${runId}, sessionId ${thread.session.id}, agentId ${callee.id}.\n\nMessage sent to ${calledAs}, in the thread this conversation already has with it. It finishes what it is doing there first, then handles it under that runId; if what it is doing stops on a question for the user, it handles it in a thread of its own instead. You will not receive the answer here.`
                }

                // A call that waits for the answer waits for the thread too, its progress block kept alive.
                let claim: ThreadClaim | null = thread && !thread.busy ? 'claimed' : null
                if (thread?.busy) {
                    const stopHeartbeat = startHeartbeat(emit)
                    const signal = ctx.abortSignal ?? abortSignal
                    try {
                        claim = await claimCallThread(callee.id, thread.session.id, runId, () => callerGone() || signal?.aborted === true)
                    } finally {
                        stopHeartbeat()
                    }
                }
                if (claim === 'calleeGone') return refuse(gone)
                // Stopped while it waited, the call opens nothing: an empty thread would take the next calls.
                if (claim === 'callerGone') {
                    endSubRun(progress, 'the call was stopped before it started')
                    emit()
                    return `(error calling ${calledAs}: the call was stopped before it started)`
                }
                const carriedOn = claim === 'claimed' && thread ? thread.session : null
                const { session, run } = carriedOn ? { session: carriedOn, run: await start(carriedOn, { opened: false }) } : await startInNewThread()
                if ('stopReason' in run) {
                    endSubRun(progress, run.stopReason)
                    emit()
                    return run.reply
                }

                // What an API client reading this call (get_run includeToolCalls) follows the called run with.
                // First, so the 2,000 characters that client gets of a long answer still hold it.
                const calledRun = `Called run: runId ${run.runId}, sessionId ${session.id}, agentId ${callee.id}.\n\n`

                if (!wait) {
                    // The run drains itself, so a dispatched call needs nothing here to keep going.
                    progress.status = 'dispatched'
                    emit()
                    const where = carriedOn ? 'in the thread this conversation already has with it' : 'in its own session'
                    return `${calledRun}Message dispatched to ${calledAs}. It is handling it ${where}; you will not receive the answer here.`
                }

                const stopHeartbeat = startHeartbeat(emit)
                try {
                    const outcome = await followSubRun(run, progress, { onChange: emit, parentSignal: ctx.abortSignal ?? abortSignal })
                    endSubRun(progress, outcome.stopReason)
                    emit()
                    return calledRun + (outcome.stopReason === undefined ? outcome.text || '(the coworker returned no text)' : `(error calling ${calledAs}: ${renderSubRunOutcome(outcome, progress)})`)
                } catch (err) {
                    const reason = errorMessage(err)
                    endSubRun(progress, reason)
                    emit()
                    return `${calledRun}(error calling ${calledAs}: ${reason})`
                } finally {
                    stopHeartbeat()
                }
            },
        }),
    }
}
