import { ANTIGRAVITY_LIMIT, ANTIGRAVITY_MODEL_NOT_IN_PLAN, ANTIGRAVITY_VERIFY_ACCOUNT, agyCliModel, antigravityQuotaGroup, effortFor, modelContextWindow, type ContextOccupancy, type ReasoningEffort } from '@rerun/contracts'
import type { ToolSet } from 'ai'
import { setTimeout as wait } from 'node:timers/promises'
import { ensureAgyAuth } from '../connections/agy-auth.js'
import { recordAgySession } from '../connections/agy-account.js'
import { antigravityPlanLimits } from '../connections/agy-plan-limits.js'
import { spentPlanWindow } from '../connections/plan-limits.js'
import { formatResetTime } from '../lib/reset-time.js'
import type { LoadedConnection } from '../connections/types.js'
import { newId } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { resolveTransport } from '../tools/mcp.js'
import type { RunMcpServer } from '../tools/mcp-relay.js'
import { serveAgyBridge, type AgyBridge } from '../tools/agy-bridge.js'
import { AcpRequestError, type AcpMcpServer, type AcpPermissionOutcome, type AcpPermissionRequest, type AcpPromptResult, type AcpSession, type AcpSessionMeta, type AcpUpdate } from './acp/client.js'
import { agyHost, agyRunHost, type AgyAgent, type AgyHost } from './acp/host.js'
import { AGY_TOOL_NAME_MAX, agyFailureOf, agyFinishReason, agyPromptBlocks, agyServerNames, agyToolCall, agyToolResult, agyUsage, isAgyFileRead, isClientMcpCall, opensLikeAFailure, promptSystem, type AgyFailure, type CallOptions, type Prompt, type StreamPart } from './antigravity-stream.js'
import type { ScreenshotLookup } from './cli-mcp-config.js'
import type { LanguageModelV3 } from './opencode.js'
import { BRIDGE_SERVER_NAME } from './types.js'

const ANTIGRAVITY_PROVIDER = 'antigravity'

// What a run hands the model beyond its prompt. `tools` are Rerun's own, bridged to Antigravity over
// MCP; `mcpServers` the coworker's, through the engine's relays. A one-shot call (compaction, the
// curator, a vision question) has neither.
export type AntigravityModelOptions = {
    connection: LoadedConnection | null
    model: string
    agentId: string
    system?: string
    effort?: ReasoningEffort | null
    // Antigravity's own `read_file` stays (see `keepsAgyFileReader`); without it the run has none of its tools.
    fileReader?: boolean
    tools?: ToolSet
    mcpServers?: RunMcpServer[]
    screenshots?: ScreenshotLookup
    // The run's own signal: a bridged tool call outlives Antigravity's request, not the run.
    runSignal?: AbortSignal
    // How long a refused sign-in is given to come back before the run fails on it (tests shorten it).
    authRecheckDelaysMs?: readonly number[]
}

export type AntigravityModel = { model: LanguageModelV3; close: () => Promise<void>; contextUsage: () => ContextOccupancy | undefined }

class AntigravityError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'AntigravityError'
    }
}

const headersOf = (headers: Record<string, string> | undefined) => Object.entries(headers ?? {}).map(([name, value]) => ({ name, value }))

// The coworker's servers as Antigravity takes them: over HTTP (a relay of the engine, or the server's
// own address), or started by Antigravity itself. It has no SSE transport: an SSE server it would dial
// is left out rather than mangled, as with Codex.
export function agyMcpServers(servers: RunMcpServer[], names: ReadonlyMap<string, string> = relayedAgyNames(servers)): AcpMcpServer[] {
    return servers.flatMap((server): AcpMcpServer[] => {
        if (server.name === BRIDGE_SERVER_NAME) return []
        if (server.relayHttp) return [{ type: 'http', name: names.get(server.name) ?? server.name, url: server.relayHttp.url, headers: [{ name: 'Authorization', value: `Bearer ${server.relayHttp.bearerToken}` }] }]
        if (server.runsOn) return []
        const kind = resolveTransport(server)
        if (kind === 'http' && server.url) return [{ type: 'http', name: server.name, url: server.url, headers: headersOf(server.headers) }]
        if (kind === 'stdio' && server.command) return [{ name: server.name, command: server.command, args: server.args ?? [], env: headersOf(server.env) }]
        return []
    })
}

// Only a relay's tools are known before the session opens: only a relayed server can be renamed.
function relayedAgyNames(servers: RunMcpServer[]): Map<string, string> {
    const relayed = servers.map(server => ({ name: server.name, tools: server.relayHttp && server.relay && server.name !== BRIDGE_SERVER_NAME ? server.relay.tools.map(tool => tool.name) : undefined }))
    const names = agyServerNames(relayed)
    for (const server of relayed) {
        const name = names.get(server.name) ?? server.name
        const unreachable = server.tools?.filter(tool => `mcp_${name}_${tool}`.length > AGY_TOOL_NAME_MAX) ?? []
        if (unreachable.length) logger.warn({ server: server.name, tools: unreachable }, 'antigravity: tool names too long for agy, their calls will be refused')
    }
    return names
}

const SESSION_GONE = new Set([-32002, -32602, -32603])

// The sentence a refusal is stored as, the one the chat knows (`describeSubscriptionLimit`), never
// Antigravity's own. A spent quota is read again to say which window ran out and when it comes back.
async function agyFailureSentence(failure: AgyFailure, connection: LoadedConnection, model: string): Promise<string> {
    switch (failure.kind) {
        case 'quota': {
            await antigravityPlanLimits.refresh(connection)
            const spent = spentPlanWindow(connection.id, model)
            const group = antigravityQuotaGroup(model) === '3p' ? 'Claude and GPT models' : 'Gemini models'
            const window = spent?.kind === 'weekly' ? 'weekly window, ' : spent?.kind === 'session' ? '5-hour window, ' : ''
            const resetsAt = spent?.resetsAt ? new Date(spent.resetsAt) : failure.resetsInMs !== null ? new Date(Date.now() + failure.resetsInMs) : null
            return `${ANTIGRAVITY_LIMIT}: ${window}${group}${resetsAt ? ` · resets ${formatResetTime(resetsAt)}` : ''}`
        }
        case 'verify':
            return failure.url ? `${ANTIGRAVITY_VERIFY_ACCOUNT} · ${failure.url}` : ANTIGRAVITY_VERIFY_ACCOUNT
        case 'capacity':
            return 'This model is at capacity on Google (MODEL_CAPACITY_EXHAUSTED): try again in a moment or pick another model.'
        case 'auth':
            return 'Antigravity sign-in refused (401): sign in to the Google account again in AI providers.'
        case 'blocked':
            return 'Provider returned error: Google turned this request down (RESOURCE_EXHAUSTED) while the plan still has room.'
        case 'other':
            return `Provider returned error: ${failure.text}`
    }
}

// Google out of reach reads as a sign-in refused (`-32000` at `session/new`, "token may still be
// valid"): the sign-in is only taken as refused once it has failed again over half a minute.
const AUTH_RECHECK_DELAYS_MS = [5_000, 10_000, 20_000]

async function newSessionRechecked(open: () => Promise<AcpSession>, delays: readonly number[], signal?: AbortSignal): Promise<AcpSession> {
    for (let attempt = 0; ; attempt++) {
        try {
            return await open()
        } catch (error) {
            const refused = error instanceof AcpRequestError && error.rpc.code === -32000
            if (!refused) throw error
            const delay = delays[attempt]
            if (delay === undefined) throw new AntigravityError('Antigravity sign-in refused (401): sign in to the Google account again in AI providers.')
            await wait(delay, undefined, { signal })
        }
    }
}

// A one-shot call that wants an object (`generateObject`) is asked for it in words: Antigravity takes
// no response format.
function jsonAnswerBlock(options: CallOptions): Array<{ type: 'text'; text: string }> {
    if (options.responseFormat?.type !== 'json') return []
    const schema = options.responseFormat.schema ? ` It must match this JSON schema: ${JSON.stringify(options.responseFormat.schema)}` : ''
    return [{ type: 'text', text: `Answer with one JSON value and nothing else: no prose, no code fence.${schema}` }]
}

// What a model wrapped in a code fence anyway.
export function withoutCodeFence(text: string): string {
    const fenced = /^\s*```(?:json)?\s*\n([\s\S]*?)\n\s*```\s*$/.exec(text)
    return fenced ? fenced[1]! : text
}

// The thread a session can pick up again (see `cliThreadToResume`), read from the run's options.
function resumeIdOf(options: CallOptions): string | undefined {
    const value = (options.providerOptions?.[ANTIGRAVITY_PROVIDER] as { sessionId?: unknown } | undefined)?.sessionId
    return typeof value === 'string' && value ? value : undefined
}

// A model the account does not serve answers `-32602 Unknown model ID`.
async function chooseModel(host: AgyHost, session: AcpSession, model: string, effort: ReasoningEffort | null | undefined): Promise<void> {
    const cliModel = agyCliModel(model)
    const current = session.configOptions?.find(option => option.id === 'model')?.currentValue
    if (current !== cliModel) {
        try {
            await host.setConfig(session.sessionId, 'model', cliModel)
        } catch (error) {
            if (error instanceof AcpRequestError && error.rpc.code === -32602) throw new AntigravityError(`${ANTIGRAVITY_MODEL_NOT_IN_PLAN} \`${model}\``)
            throw error
        }
    }
    const level = effortFor('antigravity', model, effort ?? null)
    if (level) await host.setConfig(session.sessionId, 'thought_level', level).catch(err => logger.warn({ err, model, level }, 'antigravity refused a thinking level'))
}

type Blocks = { text?: string; reasoning?: string }
type ToolResultValue = Extract<StreamPart, { type: 'tool-result' }>['result']

// Turns the updates of one prompt into the parts of the AI SDK stream. A turn of Antigravity is one
// step to the loop: its tool calls come back already run, as with the other CLIs.
class TurnTranslator {
    private readonly open: Blocks = {}
    // A message that opens like one of Antigravity's failures, held back until the turn ends.
    private held: { messageId: string | undefined; text: string } | null = null
    private readonly answered = new Set<string>()
    private readonly calls = new Map<string, { toolName: string; done: boolean }>()
    constructor(
        private readonly emit: (part: StreamPart) => void,
        private readonly serverNames: readonly string[],
        private readonly bridgeTools: ReadonlySet<string>,
        private readonly realNames: ReadonlyMap<string, string>,
        private readonly maxTokens: number | undefined,
        private readonly onOccupancy: (occupancy: ContextOccupancy) => void,
    ) {}

    private closeText(): void {
        if (this.open.text) this.emit({ type: 'text-end', id: this.open.text })
        this.open.text = undefined
    }

    private closeReasoning(): void {
        if (this.open.reasoning) this.emit({ type: 'reasoning-end', id: this.open.reasoning })
        this.open.reasoning = undefined
    }

    closeAll(): void {
        this.closeText()
        this.closeReasoning()
    }

    private text(delta: string, messageId: string | undefined): void {
        const id = `text-${messageId ?? 'turn'}`
        this.closeReasoning()
        if (this.open.text !== id) {
            this.closeText()
            this.open.text = id
            this.emit({ type: 'text-start', id })
        }
        this.emit({ type: 'text-delta', id, delta })
    }

    private message(delta: string, messageId: string | undefined): void {
        const key = messageId ?? 'turn'
        if (this.held && this.held.messageId === messageId) {
            this.held.text += delta
            return
        }
        // Another message came after it: the held one was part of the answer, and goes out first.
        this.releaseHeld()
        if (!this.answered.has(key) && opensLikeAFailure(delta)) {
            this.held = { messageId, text: delta }
            return
        }
        this.answered.add(key)
        this.text(delta, messageId)
    }

    // A held message that turned out to be an answer after all goes out as one.
    private releaseHeld(): void {
        if (!this.held) return
        const { messageId, text } = this.held
        this.held = null
        this.answered.add(messageId ?? 'turn')
        this.text(text, messageId)
    }

    // What the turn ended on, when it was one of Antigravity's failures.
    failure(): AgyFailure | null {
        const failure = this.held ? agyFailureOf(this.held.text) : null
        if (!failure) this.releaseHeld()
        return failure
    }

    private thought(delta: string, messageId: string | undefined): void {
        this.releaseHeld()
        const id = `reasoning-${messageId ?? 'turn'}`
        this.closeText()
        if (this.open.reasoning !== id) {
            this.closeReasoning()
            this.open.reasoning = id
            this.emit({ type: 'reasoning-start', id })
        }
        this.emit({ type: 'reasoning-delta', id, delta })
    }

    private toolCall(update: Extract<AcpUpdate, { toolCallId: string }>): void {
        const known = this.calls.get(update.toolCallId)
        if (!known) {
            this.releaseHeld()
            this.closeAll()
            const { toolName, input } = agyToolCall(update, this.serverNames, this.bridgeTools, this.realNames)
            const json = JSON.stringify(input)
            this.calls.set(update.toolCallId, { toolName, done: false })
            this.emit({ type: 'tool-input-start', id: update.toolCallId, toolName, providerExecuted: true, dynamic: true })
            this.emit({ type: 'tool-input-delta', id: update.toolCallId, delta: json })
            this.emit({ type: 'tool-input-end', id: update.toolCallId })
            this.emit({ type: 'tool-call', toolCallId: update.toolCallId, toolName, input: json, providerExecuted: true, dynamic: true })
        }
        const call = this.calls.get(update.toolCallId)!
        if (call.done || (update.status !== 'completed' && update.status !== 'failed')) return
        call.done = true
        this.emit({ type: 'tool-result', toolCallId: update.toolCallId, toolName: call.toolName, result: (agyToolResult(update) ?? '') as ToolResultValue, dynamic: true, ...(update.status === 'failed' ? { isError: true } : {}) })
    }

    update(update: AcpUpdate): void {
        switch (update.sessionUpdate) {
            case 'agent_message_chunk':
            case 'agent_thought_chunk': {
                const chunk = update as Extract<AcpUpdate, { content: unknown; messageId?: string }>
                const delta = chunk.content?.type === 'text' && typeof chunk.content.text === 'string' ? chunk.content.text : ''
                if (!delta) return
                if (update.sessionUpdate === 'agent_thought_chunk') return this.thought(delta, chunk.messageId)
                return this.message(delta, chunk.messageId)
            }
            case 'tool_call':
            case 'tool_call_update':
                return this.toolCall(update as Extract<AcpUpdate, { toolCallId: string }>)
            case 'usage_update': {
                const usage = update as Extract<AcpUpdate, { used: number; size: number }>
                if (typeof usage.used === 'number' && usage.used > 0) this.onOccupancy({ usedTokens: usage.used, maxTokens: Math.min(usage.size, this.maxTokens ?? usage.size) })
                return
            }
            default:
                return
        }
    }

    // A call Antigravity never closed (the turn was stopped) still gets its result, or the history would
    // hold a call with no answer.
    closeCalls(reason: string): void {
        for (const [toolCallId, call] of this.calls) {
            if (call.done) continue
            call.done = true
            this.emit({ type: 'tool-result', toolCallId, toolName: call.toolName, result: reason, isError: true, dynamic: true })
        }
    }
}

export function antigravityLanguageModel(options: AntigravityModelOptions): AntigravityModel {
    const { connection, model, agentId } = options
    let bridge: Promise<AgyBridge> | null = null
    let occupancy: ContextOccupancy | undefined
    const tools = options.tools && Object.keys(options.tools).length > 0 ? options.tools : undefined
    const agent: AgyAgent = options.fileReader ? 'rerun' : 'rerun-readonly'

    const servers = async (names: ReadonlyMap<string, string>): Promise<AcpMcpServer[]> => {
        const relayed = agyMcpServers(options.mcpServers ?? [], names)
        if (!tools) return relayed
        bridge ??= serveAgyBridge(tools, { agentId, screenshots: options.screenshots, signal: options.runSignal })
        const served = await bridge
        return [{ type: 'http', name: BRIDGE_SERVER_NAME, url: served.url, headers: [{ name: 'Authorization', value: `Bearer ${served.bearerToken}` }] }, ...relayed]
    }

    const permission = async (request: AcpPermissionRequest): Promise<AcpPermissionOutcome> => {
        const approved = isClientMcpCall(request.toolCall) || (agent === 'rerun' && isAgyFileRead(request.toolCall))
        const allow = approved ? request.options.find(option => option.kind === 'allow_once') : undefined
        const refuse = request.options.find(option => option.kind === 'reject_once')
        const chosen = allow ?? refuse
        return chosen ? { outcome: { outcome: 'selected', optionId: chosen.optionId } } : { outcome: { outcome: 'cancelled' } }
    }

    const openSession = async (host: AgyHost, callOptions: CallOptions, system: string | undefined, mcpServers: AcpMcpServer[]): Promise<{ session: AcpSession; resumed: boolean }> => {
        const meta: AcpSessionMeta = { antigravity: { ...(system ? { systemPrompt: { append: system } } : {}), ...(tools ? { eagerMcpServers: [BRIDGE_SERVER_NAME] } : {}) } }
        const resumeId = resumeIdOf(callOptions)
        if (resumeId) {
            try {
                return { session: await host.resumeSession(resumeId, mcpServers, meta), resumed: true }
            } catch (error) {
                if (!(error instanceof AcpRequestError) || !SESSION_GONE.has(error.rpc.code)) throw error
                logger.info({ agent: agentId, session: resumeId }, 'antigravity session gone, starting a new one from the transcript')
            }
        }
        const session = await newSessionRechecked(() => host.newSession(mcpServers, meta), options.authRecheckDelaysMs ?? AUTH_RECHECK_DELAYS_MS, callOptions.abortSignal)
        if (connection) recordAgySession(connection.id, session)
        return { session, resumed: false }
    }

    const doStream = async (callOptions: CallOptions) => {
        if (!connection) throw new AntigravityError('No Google AI plan is connected for this run')
        await ensureAgyAuth(connection)
        const agyNames = relayedAgyNames(options.mcpServers ?? [])
        const mcpServers = await servers(agyNames)
        const host = mcpServers.length > 0 ? agyRunHost(connection.id, agent) : agyHost(connection.id, agent)
        const system = options.system ?? (promptSystem(callOptions.prompt as Prompt) || undefined)
        const { session, resumed } = await openSession(host, callOptions, system, mcpServers).catch((error: unknown) => {
            host.release()
            throw error
        })
        const sessionId = session.sessionId
        // A run stopped while its session opened: the signal fired before anyone listened, and would
        // never reach Antigravity, which would run the whole turn.
        try {
            await chooseModel(host, session, model, options.effort)
            callOptions.abortSignal?.throwIfAborted()
        } catch (error) {
            await host.closeSession(sessionId)
            throw error
        }
        // Antigravity only names a tool `mcp_rerun_…` when it comes from Rerun's own server.
        const serverNames = [BRIDGE_SERVER_NAME, ...mcpServers.map(server => server.name)]
        const realNames = new Map([...agyNames].map(([own, short]) => [short, own]))
        const bridgeTools = new Set(Object.keys(tools ?? {}))
        const blocks = [...agyPromptBlocks(callOptions.prompt as Prompt, resumed), ...jsonAnswerBlock(callOptions)]

        let closed = false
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
                const finish = () => {
                    if (closed) return
                    closed = true
                    controller.close()
                }
                const translator = new TurnTranslator(emit, serverNames, bridgeTools, realNames, modelContextWindow(model, 'antigravity'), reading => {
                    occupancy = reading
                })
                const abort = () => host.cancel(sessionId)
                callOptions.abortSignal?.addEventListener('abort', abort, { once: true })
                host.listen(sessionId, { onUpdate: update => translator.update(update), onPermission: permission })
                emit({ type: 'stream-start', warnings: [] })
                emit({ type: 'response-metadata', id: newId(), timestamp: new Date(), modelId: model })
                host.prompt(sessionId, blocks)
                    .then(async (result: AcpPromptResult) => {
                        // `refusal` is the plan's quota spent: Antigravity stops there, with or without a word.
                        const failure = translator.failure() ?? (result.stopReason === 'refusal' ? ({ kind: 'quota', resetsInMs: null } as const) : null)
                        translator.closeAll()
                        translator.closeCalls('The turn ended before this call answered.')
                        if (failure) emit({ type: 'error', error: new AntigravityError(await agyFailureSentence(failure, connection, model)) })
                        emit({ type: 'finish', finishReason: agyFinishReason(result.stopReason), usage: agyUsage(result.usage), providerMetadata: { [ANTIGRAVITY_PROVIDER]: { sessionId } } })
                    })
                    .catch((error: unknown) => {
                        translator.closeAll()
                        translator.closeCalls('Antigravity stopped before this call answered.')
                        emit({ type: 'error', error })
                    })
                    .finally(() => {
                        callOptions.abortSignal?.removeEventListener('abort', abort)
                        finish()
                        void host.closeSession(sessionId)
                    })
            },
            cancel: () => {
                closed = true
                host.cancel(sessionId)
            },
        })
        return { stream, request: { body: { sessionId, resumed } } }
    }

    // One-shot calls read the whole answer: the same session, gathered.
    const doGenerate = async (callOptions: CallOptions) => {
        const { stream } = await doStream({ ...callOptions, providerOptions: undefined })
        let text = ''
        let reasoning = ''
        let finish: Extract<StreamPart, { type: 'finish' }> | undefined
        const reader = stream.getReader()
        for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            if (value.type === 'text-delta') text += value.delta
            if (value.type === 'reasoning-delta') reasoning += value.delta
            if (value.type === 'error') throw value.error
            if (value.type === 'finish') finish = value
        }
        if (!finish) throw new AntigravityError('Antigravity ended the call without an answer')
        const answer = callOptions.responseFormat?.type === 'json' ? withoutCodeFence(text) : text
        const content = [...(reasoning ? [{ type: 'reasoning' as const, text: reasoning }] : []), { type: 'text' as const, text: answer }]
        return { content, finishReason: finish.finishReason, usage: finish.usage, providerMetadata: finish.providerMetadata, warnings: [] }
    }

    const languageModel: LanguageModelV3 = {
        specificationVersion: 'v3',
        provider: ANTIGRAVITY_PROVIDER,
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
