import { customContextWindow } from '../../connections/custom-catalog.js'
import type { LoadedConnection } from '../../connections/types.js'
import { opencodeModel } from '../../connections/opencode-catalog.js'
import { generateText, type LanguageModelUsage, type ModelMessage } from 'ai'
import { CLAUDE_DEFAULT_TRIGGER_TOKENS, COMPACTION_FINISH_REASON, RERUN_MODELS, isContextPart, modelContextWindow, modelPriceStep, rerunTierOf, type ContextOccupancy, type Provider } from '@rerun/contracts'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { workspaceDir } from '../../config/paths.js'
import { modelFor, type ModelOverride } from '../../agents/providers.js'
import { rerunCatalogModel } from '../../agents/rerun-upstream.js'
import { sendsReasoningBack } from '../../agents/opencode.js'
import { withoutQuickRepliesCalls } from '../../agents/quick-replies-stream.js'
import { CLI_PROVIDERS } from '../../agents/types.js'
import { forgetCliThread } from '../../agents/cli-threads.js'
import { providerRuntime } from '../../agents/provider-registry.js'
import { CUSTOM_ENDPOINT_PATIENCE_MS } from '../../agents/custom-endpoint-fetch.js'
import { ensureCliAuth } from '../../connections/cli-auth.js'
import { listMessagesAfter } from '../../db/repos/messages.js'
import { getLatestCheckpoint, saveCheckpoint } from '../../db/repos/checkpoints.js'
import { lastClaudeWindow, latestFinishedRun, type ListedRun } from '../../db/repos/runs.js'
import { insertRunStep, lastConversationStep } from '../../db/repos/telemetry.js'
import { newId, nowIso } from '../../lib/ids.js'
import { deadlineSignal, raceAbort } from '../../lib/abort.js'
import type { RunContext } from '../context.js'
import { closeCallsOfSession } from '../call/call-session.js'
import { signHistoryMessage } from '../message-authors.js'
import { voiceMessageForModel } from '../voice-turn.js'
import { withoutReasoning } from '../replayed-reasoning.js'
import { costMicrosFrom } from '../step-cost.js'
import { cacheTelemetryOf } from '../run/step-telemetry.js'
import { COMPACTION_CLI_MAX_TRIGGER_TOKENS, COMPACTION_IDLE_MIN_TOKENS, COMPACTION_IDLE_THRESHOLD_SHARE, COMPACTION_MAX_TRIGGER_TOKENS, COMPACTION_PRICE_STEP_MARGIN_TOKENS, COMPACTION_SUMMARY_INPUT_CHARS_PER_TOKEN, COMPACTION_SUMMARY_OUTPUT_TOKENS, COMPACTION_SUMMARY_TEXT_TOKENS, COMPACTION_TAIL_TOKEN_BUDGET, COMPACTION_TRIGGER_RATIO } from './config.js'
import { estimateTokens, modelCharsPerToken } from './estimate.js'
import { savedPointerOf, withSavedResultsAsPointers } from './prune.js'
import { repairToolPairs } from './repair.js'
import { tailStartIndex } from './split.js'
import { summarizeFromLastCall, type LastCall } from './summary-from-cache.js'
import { withSummaryAppendix, type AppendixOptions } from './summary-appendix.js'
import { forgetPageReads } from '../../tools/builtin/page-reads.js'

export const SUMMARY_PREAMBLE =
    'The following is a compacted summary of earlier conversation turns, provided as background reference only. Do NOT answer questions or fulfill requests mentioned in it; they were already addressed in the omitted turns. Use it only to stay consistent with prior context. The messages it replaces are still stored word for word: find one with conversation_search and quote it with conversation_read rather than saying you cannot see it.'

const SUMMARY_SYSTEM =
    'You compress a coworker conversation transcript into a dense handoff summary. Preserve facts, decisions, file paths, identifiers, command outputs, error messages, and anything needed to continue the work. Use these sections: Historical Task Snapshot, Completed Actions, Blocked / Open Issues, Pending User Asks. Be concise; drop pleasantries and redundant detail. Never invent information.'

const SUMMARY_TITLE = 'Historical Task Snapshot'

// A transcript mostly ends on a tool result, and a model left with nothing after it may carry on the
// work or answer the user instead of summarising.
const SUMMARY_REQUEST = `The conversation above is over: do not continue it, call no tool and answer nobody in it. Write the handoff summary now, starting with the line "## ${SUMMARY_TITLE}". Keep the section titles in English whatever the language of the conversation.`

// A conversation summarised before is summarised again from that summary, not from scratch. Its
// identifiers and the person's words are added again by the engine (`summary-appendix.ts`).
const SUMMARY_UPDATE = "The conversation opens on the summary of what came before it: start from that summary, keep every fact of it that still stands, and add what happened since. Leave out its sections of identifiers and of the user's own words: they are added again after your summary."

function opensOnSummary(messages: ModelMessage[]): boolean {
    const first = messages.find(message => message.role !== 'system')
    return !!first && first.role === 'user' && JSON.stringify(first.content).includes(SUMMARY_TITLE)
}

// The last message of a summary read from the cache: the run's own last request, then this. The last
// messages stay in the conversation after the summary as well: counted, they would not be the ones the
// model sees, which the provider groups its own way, so it summarises them too.
export function summaryAsk(updates = false): string {
    return `${SUMMARY_SYSTEM}\n\nSummarise everything above. ${updates ? `${SUMMARY_UPDATE} ` : ''}${SUMMARY_REQUEST}`
}

// A summary of a long history on a slow model takes minutes, so the ceiling is generous: it only has
// to keep a provider that never answers from holding the run, which then goes on uncompacted. A
// custom endpoint (a local model) reads a long prompt for as long as one of its steps would.
const COMPACTION_TIMEOUT_MS = 15 * 60 * 1000

function summaryTimeoutMs(provider: Provider): number {
    return provider === 'custom' ? CUSTOM_ENDPOINT_PATIENCE_MS : COMPACTION_TIMEOUT_MS
}

// Only `body` gives way to the budget; `pointer` is where a cut result can be read again whole. The
// tools give way first: a message or an earlier summary has no copy to read again once cut.
type SummaryPiece = { before: string; body: string; after: string; pointer: string; yields: 'tool' | 'text' }

function textPiece(body: string): SummaryPiece {
    return { before: '', body, after: '', pointer: '', yields: 'text' }
}

function pieceOf(part: unknown): SummaryPiece | undefined {
    if (typeof part === 'string') return textPiece(part)
    if (!part || typeof part !== 'object') return undefined
    const p = part as Record<string, unknown>
    // The memories recalled for a turn and its timestamp were context, not conversation.
    if (isContextPart(p)) return undefined
    if (p.type === 'text' && typeof p.text === 'string') return textPiece(p.text)
    if (p.type === 'tool-call') return { before: `→ called ${String(p.toolName)}(`, body: JSON.stringify(p.input ?? {}), after: ')', pointer: '', yields: 'tool' }
    if (p.type === 'tool-result') {
        const output = p.output as { type?: string; value?: unknown } | undefined
        // A result read as text stays text: as JSON every line break of the code it holds turns into `\n`.
        const body = typeof output?.value === 'string' ? output.value : JSON.stringify(output?.value ?? output ?? '')
        return { before: `← ${String(p.toolName)} result: `, body, after: '', pointer: output ? savedPointerOf({ type: output.type ?? 'text', value: output.value }) : '', yields: 'tool' }
    }
    return undefined
}

// The largest length every body can keep so that all of them fit in `budget`: a body under it stays whole.
function bodyCap(lengths: number[], budget: number): number {
    const sorted = [...lengths].sort((a, b) => a - b)
    let left = budget
    for (let i = 0; i < sorted.length; i++) {
        const share = Math.floor(left / (sorted.length - i))
        if (sorted[i] > share) return Math.max(0, share)
        left -= sorted[i]
    }
    return Infinity
}

function cutMarker({ pointer }: SummaryPiece, cutChars: number): string {
    return `\n…[${cutChars} characters cut${pointer}]…\n`
}

// Cutting a body no longer than the note that replaces it would only lengthen it.
function cuttable(piece: SummaryPiece): boolean {
    return piece.body.length > cutMarker(piece, piece.body.length).length
}

function cutBody(piece: SummaryPiece, cap: number): string {
    const { body } = piece
    if (body.length <= cap) return body
    const head = Math.ceil(cap * 0.75)
    return `${body.slice(0, head)}${cutMarker(piece, body.length - cap)}${body.slice(body.length - (cap - head))}`
}

export function serializeForSummary(messages: ModelMessage[], budgetChars: number): string {
    const turns = messages.map(message => {
        const content = message.content as unknown
        const parts = typeof content === 'string' ? [content] : Array.isArray(content) ? content : []
        return { role: message.role, pieces: parts.map(pieceOf).filter((piece): piece is SummaryPiece => !!piece && !!(piece.before || piece.body)) }
    })
    const pieces = turns.flatMap(turn => turn.pieces)
    // The note of a cut body is held back in advance, at its longest.
    const fixedChars = (piece: SummaryPiece) => piece.before.length + piece.after.length + 1 + (cuttable(piece) ? cutMarker(piece, piece.body.length).length : piece.body.length)
    const frame = turns.reduce((sum, turn) => sum + turn.role.length + 5, 0) + pieces.reduce((sum, piece) => sum + fixedChars(piece), 0)
    const cuttableLengths = (yields: SummaryPiece['yields']) => pieces.filter(piece => piece.yields === yields && cuttable(piece)).map(piece => piece.body.length)
    const room = budgetChars - frame
    const textCap = bodyCap(cuttableLengths('text'), room)
    const textKept = cuttableLengths('text').reduce((sum, length) => sum + Math.min(length, textCap), 0)
    const toolCap = bodyCap(cuttableLengths('tool'), room - textKept)
    const capOf = (piece: SummaryPiece) => (!cuttable(piece) ? Infinity : piece.yields === 'text' ? textCap : toolCap)
    return turns.map(turn => `[${turn.role}]\n${turn.pieces.map(piece => `${piece.before}${cutBody(piece, capOf(piece))}${piece.after}`).join('\n')}`).join('\n\n')
}

// The summary is asked of the run's own model, so what it reads stays under the threshold the run
// is compacted at, with room left for the summary it writes.
function summaryInputTokens(threshold: number): number {
    return Math.max(threshold / 2, threshold - COMPACTION_SUMMARY_TEXT_TOKENS)
}

function summaryInputBudgetChars(threshold: number, charsPerToken: number): number {
    return Math.floor(summaryInputTokens(threshold) * Math.min(COMPACTION_SUMMARY_INPUT_CHARS_PER_TOKEN, charsPerToken * 0.9)) - SUMMARY_SYSTEM.length - SUMMARY_REQUEST.length - '<transcript>\n\n</transcript>\n\n'.length
}

// The window is at least the threshold over the trigger ratio. What the summary reads and writes, its
// reasoning included, leaves an eighth of it free: what it reads is only estimated, and a strict
// server (vLLM) refuses a prompt and a `max_tokens` that add up past the window.
function summaryOutputTokens(threshold: number): number {
    const window = threshold / COMPACTION_TRIGGER_RATIO
    const room = Math.floor((threshold + window) / 2 - summaryInputTokens(threshold))
    return Math.max(COMPACTION_SUMMARY_TEXT_TOKENS, Math.min(COMPACTION_SUMMARY_OUTPUT_TOKENS, room))
}

export type CompactionSummary = { text: string; usage: LanguageModelUsage; providerMetadata: unknown; request?: { body?: unknown }; durationMs: number }

async function summarizeMiddle(ctx: RunContext, override: ModelOverride | undefined, middle: ModelMessage[], threshold: number, timeoutMs = summaryTimeoutMs(ctx.provider)): Promise<CompactionSummary> {
    const startedAt = Date.now()
    const release = await ensureCliAuth(ctx.agent.resolved.provider, ctx.agent.resolved.connection)
    try {
        const signal = deadlineSignal(timeoutMs, ctx.abortSignal)
        const { text, usage, providerMetadata, request } = await raceAbort(
            generateText({
                model: modelFor(ctx.agent, override, undefined, undefined, { sessionId: ctx.sessionId }),
                system: SUMMARY_SYSTEM,
                prompt: `<transcript>\n${serializeForSummary(middle, summaryInputBudgetChars(threshold, modelCharsPerToken(billedModel(ctx.provider, ctx.model))))}\n</transcript>\n\n${opensOnSummary(middle) ? `${SUMMARY_UPDATE} ` : ''}${SUMMARY_REQUEST}`,
                // No temperature: the reasoning models refuse any but their own (RER-719).
                maxOutputTokens: summaryOutputTokens(threshold),
                abortSignal: signal,
            }),
            signal,
        )
        return { text: text.trim(), usage, providerMetadata, request, durationMs: Date.now() - startedAt }
    } finally {
        release()
    }
}

// The providers whose own cache a summary can read the run's last request from. A CLI builds its
// requests itself, and a server of one's own (`custom`) seldom caches: it reads a transcript of its size.
export function summarizesFromCache(provider: Provider): boolean {
    return !CLI_PROVIDERS.has(provider) && provider !== 'custom'
}

export type CachedConversation = { call: () => LastCall; conversation: ModelMessage[] }

/**
 * The summary of a conversation, asked as one more message at the end of the run's last request when
 * the provider caches it, which then bills the conversation at the price of a cache read. A model that
 * calls a tool instead, writes something else than the summary, or fails, leaves the summary to a
 * transcript of `middle` in a prompt of its own. What each attempt cost is recorded. Both share one
 * deadline: a provider too slow for the first will not be given the whole of it again.
 */
export async function summarizeConversation(ctx: RunContext, override: ModelOverride | undefined, middle: ModelMessage[], threshold: number, stepNumber: number, cached?: CachedConversation): Promise<CompactionSummary> {
    const deadline = Date.now() + summaryTimeoutMs(ctx.provider)
    if (cached && summarizesFromCache(ctx.provider)) {
        try {
            const summary = await summarizeFromLastCall(ctx, cached.call(), cached.conversation, summaryAsk(opensOnSummary(cached.conversation)), summaryOutputTokens(threshold), deadline - Date.now())
            await recordCompactionUsage(ctx, stepNumber, summary)
            if (summary.calledTools.length > 0) throw new Error(`the model called ${summary.calledTools.join(', ')} instead of summarising`)
            summaryMessageOf('', summary.text)
            return summary
        } catch (error) {
            if (ctx.abortSignal?.aborted) throw error
            ctx.logger.warn({ agent: ctx.agent.id, session: ctx.sessionId, err: error }, 'summary from the cache failed, summarising a transcript instead')
        }
    }
    const left = deadline - Date.now()
    if (left <= 0) throw new Error('no time left to summarise a transcript')
    const summary = await summarizeMiddle(ctx, override, middle, threshold, left)
    await recordCompactionUsage(ctx, stepNumber, summary)
    return summary
}

// What the model wrote, checked to be a summary before the engine adds to it what it keeps word for word.
export function checkedSummary(text: string, replaced: ModelMessage[], options: AppendixOptions): string {
    summaryMessageOf('', text)
    return withSummaryAppendix(text, replaced, options)
}

export function summaryMessageOf(preamble: string, text: string): ModelMessage {
    if (!text.toLowerCase().includes(SUMMARY_TITLE.toLowerCase())) throw new Error(`the model wrote ${text.length} characters that are not a summary, starting ${JSON.stringify(text.slice(0, 100))}`)
    return { role: 'user', content: `${preamble}\n\n${text}` }
}

// The summary is a model call the run pays like any step, so it gets its row among the run's
// steps: without it the tokens a compaction saves could never be weighed against what it cost.
// Its cost goes into the run's own, its tokens do not: the run's usage stays what its steps read.
async function recordCompactionUsage(ctx: RunContext, stepNumber: number, summary: CompactionSummary): Promise<void> {
    if (!ctx.runId) return
    const { usage } = summary
    const costMicros = costMicrosFrom(summary.providerMetadata)
    if (costMicros !== null) ctx.compactionCostMicros = (ctx.compactionCostMicros ?? 0) + costMicros
    await insertRunStep(ctx.agent.id, {
        ...cacheTelemetryOf({ agentId: ctx.agent.id, sessionId: ctx.sessionId, provider: ctx.provider }, summary, { summary: true }),
        id: newId(),
        runId: ctx.runId,
        agentId: ctx.agent.id,
        sessionId: ctx.sessionId,
        stepNumber,
        provider: ctx.provider,
        model: ctx.model,
        finishReason: COMPACTION_FINISH_REASON,
        inputTokens: usage.inputTokens ?? null,
        outputTokens: usage.outputTokens ?? null,
        cachedInputTokens: usage.cachedInputTokens ?? null,
        reasoningTokens: usage.reasoningTokens ?? null,
        totalTokens: usage.totalTokens ?? null,
        cacheWriteTokens: usage.inputTokenDetails?.cacheWriteTokens ?? null,
        costMicros,
        toolCallCount: 0,
        textLength: summary.text.length,
        durationMs: summary.durationMs,
        createdAt: nowIso(),
    }).catch(err => ctx.logger.warn({ agent: ctx.agent.id, err }, 'record compaction usage failed'))
}

// An OpenCode model OpenCode published after this build is only known to the live catalog, which
// also has the fresher figure for the others.
export function runContextWindow(model: string, provider: Provider, connection?: LoadedConnection | null): number | undefined {
    if (provider === 'opencode') return opencodeModel(model)?.contextWindow ?? modelContextWindow(model, provider)
    if (provider === 'custom') return customContextWindow(connection, model)
    // A model of an organization's catalogue carries the window the hub read off OpenRouter.
    if (provider === 'rerun') return modelContextWindow(model, provider) ?? rerunCatalogModel(model)?.contextWindow ?? undefined
    return modelContextWindow(model, provider)
}

// The model a run is billed for. A box provisioned before the `rerun-max` alias still names the id
// it had then, which the hub serves as Balanced: it is counted and priced as Balanced.
export function billedModel(provider: Provider, model: string): string {
    return provider === 'rerun' ? RERUN_MODELS[rerunTierOf(model)] : model
}

// A coworker can move to a smaller model or a paid backup between turns. Reapply that route's
// headroom and price limits without changing the point the owner saved.
export function compactionThreshold(contextWindow: number, provider: Provider, model?: string, preferred?: number | null): number {
    const safe = contextWindow * COMPACTION_TRIGGER_RATIO
    if (provider === 'claude') return Math.min(safe, preferred ?? CLAUDE_DEFAULT_TRIGGER_TOKENS)
    const limit = Math.min(safe, preferred ?? Infinity)
    if (CLI_PROVIDERS.has(provider)) return Math.min(limit, COMPACTION_CLI_MAX_TRIGGER_TOKENS)
    const step = modelPriceStep(model && billedModel(provider, model))
    return Math.min(limit, COMPACTION_MAX_TRIGGER_TOKENS, step ? step - COMPACTION_PRICE_STEP_MARGIN_TOKENS : Infinity)
}

// A turn cut off while the model was still thinking goes, even to a model that reads its thoughts
// back: replayed empty, it is refused ("Assistant message must have either content or tool_calls").
function holdsOnlyReasoning(message: ModelMessage): boolean {
    return Array.isArray(message.content) && message.content.every(part => part.type === 'reasoning')
}

// What the previous run of the session last sent, as its model counted it: the context gauge of a
// CLI, the last step of an API run. It holds what the estimate can miss (images, a model it was
// never calibrated on). A summary saved after that run leaves it stale, and a CLI step adds up
// every call of its turn, so neither is taken.
async function measuredContext(ctx: RunContext, run: ListedRun | undefined, checkpointCreatedAt: string | undefined): Promise<{ usedTokens: number; maxTokens?: number } | undefined> {
    if (!run?.finishedAt || run.model !== ctx.model || run.provider !== ctx.provider) return
    if (checkpointCreatedAt && checkpointCreatedAt > run.finishedAt) return
    const gauge = run.usageJson ? (JSON.parse(run.usageJson) as { context?: ContextOccupancy }).context : undefined
    if (gauge && Number.isFinite(gauge.usedTokens) && gauge.usedTokens >= 0) return gauge
    if (CLI_PROVIDERS.has(ctx.provider)) return
    const step = await lastConversationStep(ctx.agent.id, run.id)
    return { usedTokens: (step?.inputTokens ?? 0) + (step?.outputTokens ?? 0) }
}

// How long a provider keeps a conversation in its cache: an hour (`agents/caching.ts`).
const CACHED_CONVERSATION_MS = 60 * 60 * 1000

// The previous run's last request is still in the provider's cache: the same model sent it within its
// lifetime. Past that, a summary asked at its end would write it all again at the price of a cache write.
function stillCached(ctx: RunContext, previous: ListedRun | undefined): boolean {
    return !!previous?.finishedAt && previous.model === ctx.model && Date.now() - Date.parse(previous.finishedAt) < CACHED_CONVERSATION_MS
}

// `system` is the prompt with the state of the workspace: the turn carries that state whole when the
// history holds none of it. `keepLastTurn` is for a run that carries on a turn it already started.
// `lastCall` is the request the previous run of the session last sent, rebuilt with this run's prompt
// and tools: a summary taken before the turn is asked at the end of it.
export async function prepareRunHistory(ctx: RunContext, system: string, override?: ModelOverride, signSenders = false, toolChars = 0, skipMessageId?: string, keepLastTurn = false, lastCall?: () => LastCall): Promise<ModelMessage[]> {
    return historyOf(ctx, system, { override, signSenders, toolChars, skipMessageId, keepLastTurn, lastCall })
}

export type IdleCompaction = { override?: ModelOverride; signSenders?: boolean; toolChars?: number; lastCall?: () => LastCall }

/**
 * A conversation idle for almost the lifetime of its cache, summarised while the provider still reads
 * it from there: past half of its threshold, and 60,000 tokens. `ctx.runId` is its last run, which
 * the summary's cost and step are filed under.
 */
export async function compactIdleConversation(ctx: RunContext, system: string, options: IdleCompaction): Promise<void> {
    await historyOf(ctx, system, { ...options, idle: true })
}

type HistoryOptions = IdleCompaction & { skipMessageId?: string; keepLastTurn?: boolean; idle?: boolean }

async function historyOf(ctx: RunContext, system: string, { override, signSenders = false, toolChars = 0, skipMessageId, keepLastTurn = false, lastCall, idle = false }: HistoryOptions): Promise<ModelMessage[]> {
    const agentId = ctx.agent.id
    const cp = await getLatestCheckpoint(agentId, ctx.sessionId)
    const rows = (await listMessagesAfter(agentId, ctx.sessionId, cp ? { id: cp.throughMessageId, createdAt: cp.throughCreatedAt } : undefined)).filter(row => row.id !== skipMessageId)
    const priorSummary: ModelMessage | null = cp ? (JSON.parse(cp.summaryJson) as ModelMessage) : null
    const keepsReasoning = sendsReasoningBack(ctx.provider, ctx.model)
    const replayed = (message: ModelMessage): ModelMessage => (keepsReasoning && !holdsOnlyReasoning(message) ? message : withoutReasoning(message))
    const live = rows.flatMap(r => {
        const stored = withoutQuickRepliesCalls({ role: r.role, content: JSON.parse(r.contentJson) } as ModelMessage)
        const message = stored && replayed(stored)
        if (!message || (Array.isArray(message.content) && message.content.length === 0)) return []
        const spoken = voiceMessageForModel(message)
        return [{ row: r, message: signSenders ? signHistoryMessage(spoken, r) : spoken }]
    })
    const liveMessages = live.map(entry => entry.message)
    const whole = priorSummary ? [priorSummary, ...liveMessages] : liveMessages
    // The summary reads the results whole; the model reads the earlier ones as their saved copy.
    const exists = (path: string) => existsSync(join(workspaceDir(agentId), path))
    const { messages: working, lastTurnChars } = withSavedResultsAsPointers(whole, { exists, keepLastTurn })

    const contextWindow = runContextWindow(ctx.model, ctx.provider, ctx.agent.resolved.connection)
    if (!contextWindow) return working
    const charsPerToken = modelCharsPerToken(billedModel(ctx.provider, ctx.model))
    // The previous run still sent its own results whole: what of them now goes as a pointer is not counted.
    // An idle conversation is measured on the run that just ended: the one a turn starting would leave aside.
    const previous = await latestFinishedRun(agentId, ctx.sessionId, idle ? undefined : ctx.runId).catch(() => undefined)
    const gauge = await measuredContext(ctx, previous, cp?.createdAt).catch(() => undefined)
    // Claude Code can run with a smaller window than the model supports, for example with 1M disabled.
    let window = contextWindow
    if (ctx.provider === 'claude' && previous) {
        const reported = gauge?.maxTokens ?? await lastClaudeWindow(agentId, ctx.sessionId, ctx.model).catch(() => undefined)
        if (typeof reported === 'number' && reported > 0) window = Math.min(contextWindow, reported)
    }
    const threshold = compactionThreshold(window, ctx.provider, ctx.model, ctx.agent.config.compactionTriggerTokens)
    ctx.compactionThreshold = threshold
    const measured = (gauge?.usedTokens ?? 0) - Math.ceil(lastTurnChars / charsPerToken)
    const estimated = estimateTokens(working, system, toolChars, charsPerToken)
    const trigger = idle ? Math.max(threshold * COMPACTION_IDLE_THRESHOLD_SHARE, COMPACTION_IDLE_MIN_TOKENS) : threshold
    if (Math.max(measured, estimated) < trigger) return working
    // A summary only shrinks the history. When the measure stays over the threshold without it (a CLI
    // that loads its own prompt and servers), every turn would be summarised again for nothing (RER-851).
    if (CLI_PROVIDERS.has(ctx.provider) && estimated < trigger && measured - estimateTokens(working, undefined, 0, charsPerToken) + COMPACTION_TAIL_TOKEN_BUDGET + COMPACTION_SUMMARY_TEXT_TOKENS >= trigger) {
        // On Codex that gap is the thread's own history, results it still holds whole: a new thread from `working` drops it (RER-954).
        if (providerRuntime(ctx.provider).keepsThread) forgetCliThread(agentId, ctx.sessionId)
        return working
    }

    const offset = priorSummary ? 1 : 0
    const tailStart = tailStartIndex(working, COMPACTION_TAIL_TOKEN_BUDGET, charsPerToken)
    const newThroughIndex = tailStart - 1 - offset
    if (newThroughIndex < 0) return working

    const checkpointId = newId()
    ctx.writer?.write({ type: 'data-compaction', id: checkpointId, data: { status: 'running' } })

    try {
        const middle = whole.slice(0, tailStart)
        const tail = working.slice(tailStart)
        // The previous run sent its own turn's results whole: so does the request rebuilt from its history.
        const asLastSent = lastCall && stillCached(ctx, previous) ? { call: lastCall, conversation: withSavedResultsAsPointers(whole, { exists, keepLastTurn: true }).messages } : undefined
        const summary = await summarizeConversation(ctx, override, middle, threshold, 0, asLastSent)
        const summaryMessage = summaryMessageOf(SUMMARY_PREAMBLE, checkedSummary(summary.text, middle.slice(offset), { threshold, earlier: priorSummary ?? undefined, personal: !ctx.unattended && !ctx.called }))
        const throughRow = live[newThroughIndex].row
        await saveCheckpoint(agentId, ctx.sessionId, { summaryMessage, throughMessageId: throughRow.id, throughCreatedAt: throughRow.createdAt })
        // A warm Claude call receives only the new message. Reopen it on the saved history.
        if (ctx.provider === 'claude') closeCallsOfSession(agentId, ctx.sessionId, 'history compacted')
        forgetPageReads(agentId, ctx.sessionId)
        // A resumed thread replays its whole history and never reads the summary (RER-954).
        if (providerRuntime(ctx.provider).keepsThread) forgetCliThread(agentId, ctx.sessionId)

        const view = repairToolPairs([summaryMessage, ...tail])
        const tokensRecovered = Math.max(0, estimateTokens(middle, undefined, 0, charsPerToken) - estimateTokens([summaryMessage], undefined, 0, charsPerToken))
        ctx.writer?.write({ type: 'data-compaction', id: checkpointId, data: { status: 'done', messagesCompacted: newThroughIndex + 1, tokensRecovered } })
        ctx.logger.info({ agent: agentId, session: ctx.sessionId, messagesCompacted: newThroughIndex + 1, tokensRecovered, usage: summary.usage }, 'context compacted')
        return view
    } catch (error) {
        ctx.writer?.write({ type: 'data-compaction', id: checkpointId, data: { status: 'error' } })
        ctx.logger.error({ agent: agentId, err: error }, 'compaction failed')
        return working
    }
}
