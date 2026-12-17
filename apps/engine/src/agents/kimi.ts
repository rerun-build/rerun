import { KIMI_CLIENT_REFUSED, KIMI_CONCURRENCY, KIMI_LIMIT, KIMI_MODEL_NOT_IN_PLAN, KIMI_NO_PLAN, effortFor, kimiCliModel, modelContextWindow, type ContextOccupancy, type ReasoningEffort } from '@rerun/contracts'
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
import { AcpRequestError, type AcpMcpServer, type AcpPermissionOutcome, type AcpPermissionRequest, type AcpPromptResult, type AcpSession } from './acp/client.js'
import { kimiHost, type KimiHost } from './acp/kimi-host.js'
import { gatheredAnswer, jsonAnswerBlock, TurnTranslator } from './acp/turn.js'
import { asTurnOf, takeTurn } from './acp/turn-queue.js'
import { agyMcpServers } from './antigravity.js'
import { agyFinishReason, agyUsage, promptSystem, type CallOptions, type Prompt, type StreamPart } from './antigravity-stream.js'
import type { ScreenshotLookup } from './cli-mcp-config.js'
import { KIMI_CONTEXT_WINDOW, KIMI_SIGN_IN_REFUSED, isKimiClientMcpCall, kimiFailureOf, kimiPromptBlocks, kimiToolCall, type KimiFailure, type KimiWindow } from './kimi-stream.js'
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
            logger.error({ connection: connection.id, version: KIMI_VERSION }, 'Kimi refused this version of Kimi Code CLI: move KIMI_VERSION to a release Kimi serves')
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
    const tools = options.tools && Object.keys(options.tools).length > 0 ? options.tools : undefined

    // The limits of Kimi Code's MCP client are not measured yet: the bridge keeps Antigravity's.
    const servers = async (connectionId: string): Promise<AcpMcpServer[]> => {
        const relayed = agyMcpServers(options.mcpServers ?? [])
        if (!tools) return relayed
        bridge ??= serveAcpBridge(tools, {
            agentId,
            screenshots: options.screenshots,
            signal: options.runSignal,
            answerMs: AGY_TOOL_ANSWER_MS,
            waitMs: AGY_WAIT_MS,
            resultMaxBytes: AGY_RESULT_MAX_BYTES,
            around: call => asTurnOf(connectionId, call),
            label: 'Kimi Code',
        })
        const served = await bridge
        return [{ type: 'http', name: BRIDGE_SERVER_NAME, url: served.url, headers: [{ name: 'Authorization', value: `Bearer ${served.bearerToken}` }] }, ...relayed]
    }

    const openSession = async (host: KimiHost, connection: LoadedConnection, callOptions: CallOptions): Promise<{ session: AcpSession; resumed: boolean }> => {
        const mcpServers = await servers(connection.id)
        const resumeId = resumeIdOf(callOptions)
        if (resumeId) {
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
        return { session, resumed: false }
    }

    const doStream = async (callOptions: CallOptions) => {
        if (!connection) throw new KimiError('No Kimi Code plan is connected for this run')
        await ensureKimiAuth(connection)
        const host = kimiHost(connection.id)
        const system = options.system ?? (promptSystem(callOptions.prompt as Prompt) || undefined)
        const { session, resumed } = await openSession(host, connection, callOptions)
        const sessionId = session.sessionId
        // A run stopped while its session opened: the signal fired before anyone listened, and would
        // never reach Kimi Code, which would run the whole turn.
        try {
            await configure(host, session, model, options.effort)
            callOptions.abortSignal?.throwIfAborted()
        } catch (error) {
            await host.closeSession(sessionId)
            throw error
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
                const cancel = () => host.cancel(sessionId)
                if (callOptions.abortSignal?.aborted) stopOnAbort()
                else callOptions.abortSignal?.addEventListener('abort', stopOnAbort, { once: true })
                stopped.signal.addEventListener('abort', cancel, { once: true })
                host.listen(sessionId, { onUpdate: update => translator.update(update), onPermission: permission })
                emit({ type: 'stream-start', warnings: [] })
                emit({ type: 'response-metadata', id: newId(), timestamp: new Date(), modelId: model })
                let release = () => {}
                takeTurn(connection.id, stopped.signal)
                    .then(taken => {
                        release = taken
                        return host.prompt(sessionId, blocks)
                    })
                    .then((result: AcpPromptResult) => {
                        translator.closeAll()
                        translator.closeCalls('The turn ended before this call answered.')
                        emit({ type: 'finish', finishReason: agyFinishReason(result.stopReason), usage: agyUsage(result.usage), providerMetadata: { [KIMI_PROVIDER]: { sessionId } } })
                    })
                    .catch(async (error: unknown) => {
                        translator.closeAll()
                        translator.closeCalls('Kimi Code stopped before this call answered.')
                        emit({ type: 'error', error: await kimiErrorOf(error, connection, model) })
                    })
                    .finally(() => {
                        release()
                        callOptions.abortSignal?.removeEventListener('abort', stopOnAbort)
                        if (!closed) {
                            closed = true
                            controller.close()
                        }
                        void host.closeSession(sessionId)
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
        const { stream } = await doStream({ ...callOptions, providerOptions: undefined })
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
