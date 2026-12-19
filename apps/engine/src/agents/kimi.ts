import { KIMI_CLIENT_REFUSED, KIMI_CONCURRENCY, KIMI_LIMIT, KIMI_MODEL_NOT_IN_PLAN, KIMI_NO_PLAN, effortFor, kimiCliModel, modelContextWindow, type ContextOccupancy, type ReasoningEffort } from '@rerun/contracts'
import { createHash } from 'node:crypto'
import type { ToolSet } from 'ai'
import { recordKimiSession } from '../connections/kimi-account.js'
import { ensureKimiAuth, syncKimiAuth } from '../connections/kimi-auth.js'
import { kimiPlanLimits } from '../connections/kimi-plan-limits.js'
import { readPlanLimits } from '../connections/plan-limits.js'
import type { LoadedConnection } from '../connections/types.js'
import { newId } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { formatResetTime } from '../lib/reset-time.js'
import { KIMI_VERSION } from '../runtime/kimi-cli.js'
import { serveAcpBridge, type AcpBridge } from '../tools/acp-bridge.js'
import { AGY_RESULT_MAX_BYTES, AGY_TOOL_ANSWER_MS, AGY_WAIT_MS } from '../tools/agy-bridge.js'
import type { RunMcpServer } from '../tools/mcp-relay.js'
import { AcpRequestError, type AcpMcpServer, type AcpPermissionOutcome, type AcpPermissionRequest, type AcpPromptResult, type AcpSession, type AcpUpdate } from './acp/client.js'
import { kimiHost, type KimiHost } from './acp/kimi-host.js'
import { gatheredAnswer, jsonAnswerBlock, TurnTranslator } from './acp/turn.js'
import { asTurnOf, takeTurn, type HeldTurn } from './acp/turn-queue.js'
import { agyMcpServers } from './antigravity.js'
import { agyFinishReason, agyUsage, promptSystem, type CallOptions, type Prompt, type StreamPart } from './antigravity-stream.js'
import type { ScreenshotLookup } from './cli-mcp-config.js'
import { KIMI_CONTEXT_WINDOW, KIMI_SIGN_IN_REFUSED, isKimiClientMcpCall, kimiFailureOf, kimiPromptBlocks, kimiRetryNotice, kimiToolCall, type KimiFailure, type KimiWindow } from './kimi-stream.js'
import type { LanguageModelV3 } from './opencode.js'
import { BRIDGE_SERVER_NAME } from './types.js'

const KIMI_PROVIDER = 'kimi'

// What a run hands the model beyond its prompt. `tools` are Rerun's own, bridged to Kimi Code over
// MCP; `mcpServers` the coworker's, through the engine's relays. A one-shot call (compaction, the
// curator, a vision question) has neither.
export type KimiModelOptions = {
    connection: LoadedConnection | null
    model: string
    agentId: string
    system?: string
    effort?: ReasoningEffort | null
    tools?: ToolSet
    mcpServers?: RunMcpServer[]
    screenshots?: ScreenshotLookup
    // The run's own signal: a bridged tool call outlives Kimi Code's request, not the run.
    runSignal?: AbortSignal
    // False for a one-shot call: its session is deleted once it answered, no thread picks it up again.
    keepsSession?: boolean
    // How long a stopped turn has to end before its process is let go (`CANCEL_GRACE_MS`).
    cancelGraceMs?: number
}

export type KimiModel = { model: LanguageModelV3; close: () => Promise<void>; contextUsage: () => ContextOccupancy | undefined }

class KimiError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'KimiError'
    }
}

const WINDOW_NAMES: Record<KimiWindow, string> = { session: '5-hour', weekly: 'weekly', monthly: 'monthly' }

// The sentence a refusal is stored as, the one the chat knows (`describeSubscriptionLimit`), never
// Kimi's own. A spent window is read again for the hour it comes back.
async function kimiFailureSentence(failure: KimiFailure, connection: LoadedConnection, model: string): Promise<string> {
    switch (failure.kind) {
        case 'limit': {
            await kimiPlanLimits.refresh(connection)
            const reset = readPlanLimits(connection.id)?.windows.find(window => window.kind === failure.window)?.resetsAt
            return `${KIMI_LIMIT}: ${WINDOW_NAMES[failure.window]} window${reset ? ` · resets ${formatResetTime(new Date(reset))}` : ''}`
        }
        case 'model':
            return `${KIMI_MODEL_NOT_IN_PLAN} \`${model}\``
        case 'no_plan':
            return KIMI_NO_PLAN
        case 'signed_out':
            return KIMI_SIGN_IN_REFUSED
        case 'concurrency':
            return KIMI_CONCURRENCY
        case 'client_refused':
            logger.error({ connection: connection.id, version: KIMI_VERSION }, 'Kimi refused this version of Kimi Code CLI: move the kimi pin of cli-pins.json to a release Kimi serves')
            return KIMI_CLIENT_REFUSED
        case 'context':
            return KIMI_CONTEXT_WINDOW
    }
}

// What Kimi Code refused, in the sentence the chat knows; anything else as it came.
async function kimiErrorOf(error: unknown, connection: LoadedConnection, model: string): Promise<unknown> {
    const failure = kimiFailureOf(error)
    return failure ? new KimiError(await kimiFailureSentence(failure, connection, model)) : error
}

const SESSION_GONE = new Set([-32002, -32602, -32603])

// A stopped turn Kimi Code never ends would hold the connection's turn, and every coworker on it, until
// the engine restarts: past this, its process goes and takes the turn with it.
const CANCEL_GRACE_MS = 30_000

// Kimi Code takes Rerun's prompt in the first message of a session only: a session is picked up again
// only while the prompt it opened with is still the one of the run. The volatile state rides in the
// turn (`workspaceStateUpdate`), so this changes with the coworker's configuration alone. In memory,
// as the threads it guards (`cli-threads.ts`).
const SESSION_PROMPTS_KEPT = 2_000
const sessionPrompts = new Map<string, string>()

const promptPrint = (system: string | undefined) => createHash('sha256').update(system ?? '').digest('hex')

function rememberSessionPrompt(sessionId: string, system: string | undefined): void {
    sessionPrompts.delete(sessionId)
    sessionPrompts.set(sessionId, promptPrint(system))
    if (sessionPrompts.size > SESSION_PROMPTS_KEPT) sessionPrompts.delete(sessionPrompts.keys().next().value!)
}

// The thread a session can pick up again (see `cliThreadToResume`), read from the run's options.
function resumeIdOf(options: CallOptions): string | undefined {
    const value = (options.providerOptions?.[KIMI_PROVIDER] as { sessionId?: unknown } | undefined)?.sessionId
    return typeof value === 'string' && value ? value : undefined
}

const currentOf = (session: AcpSession, id: string) => session.configOptions?.find(option => option.id === id)?.currentValue

// The model, its thinking level, and the `default` mode, where every tool call asks Rerun first.
async function configure(host: KimiHost, session: AcpSession, model: string, effort: ReasoningEffort | null | undefined): Promise<void> {
    const cliModel = kimiCliModel(model)
    if (currentOf(session, 'model') !== cliModel) {
        try {
            await host.setConfig(session.sessionId, 'model', cliModel)
        } catch (error) {
            if (error instanceof AcpRequestError && error.rpc.code === -32602) throw new KimiError(`${KIMI_MODEL_NOT_IN_PLAN} \`${model}\``)
            throw error
        }
    }
    const level = effortFor('kimi', model, effort ?? null)
    if (level && currentOf(session, 'thinking') !== level) await host.setConfig(session.sessionId, 'thinking', level).catch(err => logger.warn({ err, model, level }, 'kimi refused a thinking level'))
    if (currentOf(session, 'mode') !== 'default') await host.setConfig(session.sessionId, 'mode', 'default')
}

// Kimi Code asks before every tool call it makes in the `default` mode: a tool of a server the run
// handed over is allowed once, anything else refused.
async function permission(request: AcpPermissionRequest): Promise<AcpPermissionOutcome> {
    const allow = isKimiClientMcpCall(request.toolCall) ? request.options.find(option => option.kind === 'allow_once') : undefined
    const refuse = request.options.find(option => option.kind === 'reject_once')
    const chosen = allow ?? refuse
    return chosen ? { outcome: { outcome: 'selected', optionId: chosen.optionId } } : { outcome: { outcome: 'cancelled' } }
}

export function kimiLanguageModel(options: KimiModelOptions): KimiModel {
    const { connection, model, agentId } = options
    let bridge: Promise<AcpBridge> | null = null
    let occupancy: ContextOccupancy | undefined
    // The connection's turn this model holds now: what its bridged tools start runs as part of it.
    let heldTurn: HeldTurn | null = null
    const tools = options.tools && Object.keys(options.tools).length > 0 ? options.tools : undefined

    // The limits of Kimi Code's MCP client are not measured yet: the bridge keeps Antigravity's.
    const servers = async (): Promise<AcpMcpServer[]> => {
        const relayed = agyMcpServers(options.mcpServers ?? [])
        if (!tools) return relayed
        bridge ??= serveAcpBridge(tools, {
            agentId,
            screenshots: options.screenshots,
            signal: options.runSignal,
            answerMs: AGY_TOOL_ANSWER_MS,
            waitMs: AGY_WAIT_MS,
            resultMaxBytes: AGY_RESULT_MAX_BYTES,
            around: call => (heldTurn ? asTurnOf(heldTurn, call) : call()),
            label: 'Kimi Code',
        })
        const served = await bridge
        return [{ type: 'http', name: BRIDGE_SERVER_NAME, url: served.url, headers: [{ name: 'Authorization', value: `Bearer ${served.bearerToken}` }] }, ...relayed]
    }

    const openSession = async (host: KimiHost, connection: LoadedConnection, callOptions: CallOptions, system: string | undefined): Promise<{ session: AcpSession; resumed: boolean }> => {
        const mcpServers = await servers()
        const resumeId = resumeIdOf(callOptions)
        if (resumeId && sessionPrompts.get(resumeId) !== promptPrint(system)) {
            logger.info({ agent: agentId, session: resumeId }, 'kimi session opened on another prompt, starting a new one from the transcript')
        } else if (resumeId) {
            try {
                return { session: await host.resumeSession(resumeId, mcpServers), resumed: true }
            } catch (error) {
                if (!(error instanceof AcpRequestError) || !SESSION_GONE.has(error.rpc.code)) throw await kimiErrorOf(error, connection, model)
                logger.info({ agent: agentId, session: resumeId }, 'kimi session gone, starting a new one from the transcript')
            }
        }
        let session: AcpSession
        try {
            session = await host.newSession(mcpServers)
        } catch (error) {
            throw await kimiErrorOf(error, connection, model)
        }
        recordKimiSession(connection.id, session)
        rememberSessionPrompt(session.sessionId, system)
        return { session, resumed: false }
    }

    const doStream = async (callOptions: CallOptions, keepsSession = options.keepsSession ?? true) => {
        if (!connection) throw new KimiError('No Kimi Code plan is connected for this run')
        await ensureKimiAuth(connection)
        const host = kimiHost(connection.id)
        const system = options.system ?? (promptSystem(callOptions.prompt as Prompt) || undefined)
        const { session, resumed } = await openSession(host, connection, callOptions, system)
        const sessionId = session.sessionId
        const endSession = () => {
            if (keepsSession) return host.closeSession(sessionId)
            sessionPrompts.delete(sessionId)
            return host.deleteSession(sessionId)
        }
        // A run stopped while its session opened: the signal fired before anyone listened, and would
        // never reach Kimi Code, which would run the whole turn.
        try {
            await configure(host, session, model, options.effort)
            callOptions.abortSignal?.throwIfAborted()
        } catch (error) {
            await endSession()
            throw await kimiErrorOf(error, connection, model)
        }
        const blocks = [...kimiPromptBlocks(callOptions.prompt as Prompt, resumed, system), ...jsonAnswerBlock(callOptions)]

        let closed = false
        // Stops the wait for the connection's turn as well as the turn itself.
        const stopped = new AbortController()
        const stopOnAbort = () => stopped.abort(callOptions.abortSignal?.reason)
        const stream = new ReadableStream<StreamPart>({
            start: controller => {
                const emit = (part: StreamPart) => {
                    if (closed) return
                    try {
                        controller.enqueue(part)
                    } catch {
                        closed = true
                    }
                }
                const translator = new TurnTranslator(emit, { toolCall: kimiToolCall, holdsBack: () => false }, modelContextWindow(model, 'kimi'), reading => {
                    occupancy = reading
                })
                let settled = false
                let giveUp: NodeJS.Timeout | undefined
                const cancel = () => {
                    host.cancel(sessionId)
                    giveUp = setTimeout(() => {
                        if (settled) return
                        logger.warn({ agent: agentId, connection: connection.id, session: sessionId }, 'kimi turn did not end once stopped, stopping its process')
                        host.stop()
                    }, options.cancelGraceMs ?? CANCEL_GRACE_MS)
                    giveUp.unref()
                }
                if (callOptions.abortSignal?.aborted) stopOnAbort()
                else callOptions.abortSignal?.addEventListener('abort', stopOnAbort, { once: true })
                stopped.signal.addEventListener('abort', cancel, { once: true })
                // A retry no attempt will get past (a sign-in refused, no plan, a spent window) ends the
                // turn at once instead of holding the connection's turn through every retry of the CLI.
                let refused: string | null = null
                const onUpdate = (update: AcpUpdate) => {
                    const retry = kimiRetryNotice(update)
                    if (retry === null) return translator.update(update)
                    logger.info({ agent: agentId, connection: connection.id, retry }, 'kimi code retried a model request')
                    if (refused || !kimiFailureOf(retry)) return
                    refused = retry
                    cancel()
                }
                host.listen(sessionId, { onUpdate, onPermission: permission })
                emit({ type: 'stream-start', warnings: [] })
                emit({ type: 'response-metadata', id: newId(), timestamp: new Date(), modelId: model })
                let taken: HeldTurn | null = null
                takeTurn(connection.id, stopped.signal)
                    .then(turn => {
                        taken = turn
                        heldTurn = turn
                        return host.prompt(sessionId, blocks)
                    })
                    .then((result: AcpPromptResult) => {
                        if (refused) throw new Error(refused)
                        translator.closeAll()
                        translator.closeCalls('The turn ended before this call answered.')
                        emit({ type: 'finish', finishReason: agyFinishReason(result.stopReason), usage: agyUsage(result.usage), providerMetadata: { [KIMI_PROVIDER]: { sessionId } } })
                    })
                    .catch(async (error: unknown) => {
                        translator.closeAll()
                        translator.closeCalls('Kimi Code stopped before this call answered.')
                        emit({ type: 'error', error: await kimiErrorOf(refused ? new Error(refused) : error, connection, model) })
                    })
                    .finally(() => {
                        settled = true
                        clearTimeout(giveUp)
                        if (heldTurn === taken) heldTurn = null
                        taken?.release()
                        callOptions.abortSignal?.removeEventListener('abort', stopOnAbort)
                        if (!closed) {
                            closed = true
                            controller.close()
                        }
                        void endSession()
                        void syncKimiAuth(connection).catch(err => logger.warn({ err, connection: connection.id }, 'syncing the kimi sign-in failed'))
                    })
            },
            cancel: () => {
                closed = true
                stopped.abort(new Error('The stream was cancelled'))
            },
        })
        return { stream, request: { body: { sessionId, resumed } } }
    }

    const doGenerate = async (callOptions: CallOptions) => {
        const { stream } = await doStream({ ...callOptions, providerOptions: undefined }, false)
        return gatheredAnswer(stream, callOptions, () => new KimiError('Kimi Code ended the call without an answer'))
    }

    const languageModel: LanguageModelV3 = {
        specificationVersion: 'v3',
        provider: KIMI_PROVIDER,
        modelId: model,
        supportedUrls: {},
        doStream,
        doGenerate,
    }

    return {
        model: languageModel,
        close: async () => {
            if (bridge) await (await bridge.catch(() => null))?.close()
            bridge = null
        },
        contextUsage: () => occupancy,
    }
}
