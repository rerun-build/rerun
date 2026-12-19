import type { ModelMessage } from 'ai'
import { contextTextPart, isContextPart } from '@rerun/contracts'
import { behaviourOf, CHAT_FORMAT_PROVIDERS, sendsReasoningBack } from '../../agents/opencode.js'
import { CLI_PROVIDERS } from '../../agents/types.js'
import type { ModelOverride } from '../../agents/providers.js'
import { listMessagesAfter } from '../../db/repos/messages.js'
import { getLatestCheckpoint, saveCheckpoint } from '../../db/repos/checkpoints.js'
import type { MessageRow } from '../../db/schema.js'
import { newId } from '../../lib/ids.js'
import type { RunContext } from '../context.js'
import { withoutReasoning } from '../replayed-reasoning.js'
import { noteRunActivity } from '../run-activity.js'
import { billedModel, checkedSummary, compactionThreshold, runContextWindow, summarizeConversation, summaryMessageOf, SUMMARY_PREAMBLE } from './compact.js'
import { COMPACTION_TAIL_TOKEN_BUDGET } from './config.js'
import { estimateTokens, modelCharsPerToken } from './estimate.js'
import { repairToolPairs } from './repair.js'
import { tailStartIndex } from './split.js'
import type { LastCall } from './summary-from-cache.js'

// The summary taken before a run says its requests were already answered. One taken in the middle
// of a run covers the very request still being worked on, which is repeated right after it.
export const IN_RUN_SUMMARY_PREAMBLE =
    'The following is a compacted summary of this conversation so far, including the work already done on the request that follows it. That request is still open: carry it on from where the summary leaves off, and do not redo the actions it lists as completed.'

type StepUsage = { usage?: { inputTokens?: number; outputTokens?: number } }

export type InRunCompactionInput = { messages: ModelMessage[]; steps: ReadonlyArray<StepUsage>; stepNumber: number }

/** Returns the messages the next step is sent, or `undefined` when they go as they are. */
export type InRunCompactor = (input: InRunCompactionInput) => Promise<ModelMessage[] | undefined>

type Compacted = { summary: ModelMessage; coveredCount: number; keptUntil: number }

// The latest summary of a run, and the last message it covers: the run's own request, or a tool
// result whose call ids lead to its stored row.
export type InRunSummary = { text: string; lastCovered: ModelMessage; coversRequest: boolean; workspaceState?: string }

// `workspaceState` is the whole state of the workspace as the run started (`wholeWorkspaceState`): the
// turns that carried it may be among those the summary replaces, so it rides with the summary.
// `lastCall`: the request the run's steps send, once the model is open, for a summary read from the cache.
export type InRunCompactorOptions = { system: string; toolChars: number; override?: ModelOverride; initialMessages: ModelMessage[]; workspaceState?: string; onSummary?: (summary: InRunSummary) => void; lastCall?: () => LastCall | undefined }

function withWorkspaceState(summary: ModelMessage, workspaceState: string | undefined): ModelMessage {
    if (!workspaceState) return summary
    return { role: 'user', content: [{ type: 'text', text: String(summary.content) }, contextTextPart(workspaceState)] }
}

function hasOwnText(message: ModelMessage): boolean {
    if (typeof message.content === 'string') return message.content.trim().length > 0
    const parts = message.content as Array<{ type: string; text?: unknown }>
    return parts.some(part => part.type === 'text' && !isContextPart(part) && typeof part.text === 'string' && part.text.trim().length > 0)
}

// The request the run is answering. A backup that carries on a turn ends it with a note of its own,
// a context part, so the request is the last user message that says something.
export function turnIndexOf(messages: ModelMessage[]): number | undefined {
    for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === 'user' && hasOwnText(messages[i])) return i
    }
    return undefined
}

function lastAssistantIndex(messages: ModelMessage[]): number {
    for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'assistant') return i
    return messages.length
}

// The cut never leaves the latest step out of the tail, so the model always reads its own last call
// and what it returned, and never opens the tail on a tool result whose call went to the summary.
function cutIndex(view: ModelMessage[], charsPerToken: number): number {
    let cut = Math.min(tailStartIndex(view, COMPACTION_TAIL_TOKEN_BUDGET, charsPerToken), lastAssistantIndex(view))
    while (cut < view.length && view[cut].role === 'tool') cut++
    return cut
}

/**
 * The CLI providers run a whole turn as one step, out of reach of the loop: only the providers whose
 * steps the loop drives (the APIs, OpenCode) can be compacted between two of them.
 */
export function createInRunCompactor(ctx: RunContext, { system, toolChars, override, initialMessages, workspaceState, onSummary, lastCall }: InRunCompactorOptions): InRunCompactor | undefined {
    if (CLI_PROVIDERS.has(ctx.provider)) return undefined
    const contextWindow = runContextWindow(ctx.model, ctx.provider, ctx.agent.resolved.connection)
    if (!contextWindow) return undefined
    const threshold = compactionThreshold(contextWindow, ctx.provider, ctx.model)
    const charsPerToken = modelCharsPerToken(billedModel(ctx.provider, ctx.model))
    const estimate = (messages: ModelMessage[], withPrompt = false) => estimateTokens(messages, withPrompt ? system : undefined, withPrompt ? toolChars : 0, charsPerToken)
    const turnIndex = turnIndexOf(initialMessages)
    const behaviour = behaviourOf(ctx.provider, ctx.model)
    const bindsThinking = behaviour === 'anthropic'
    // A thought the OpenAI chat format does not send back is not counted, or a run would compact long
    // before it reaches the threshold (RER-314).
    const sendsThoughts = !CHAT_FORMAT_PROVIDERS.has(behaviour) || sendsReasoningBack(ctx.provider, ctx.model)
    const asSent = (messages: ModelMessage[]): ModelMessage[] => (sendsThoughts ? messages : messages.map(withoutReasoning))

    let compacted: Compacted | undefined
    // After a summary, done or failed, the next waits for the context to grow by another tail's
    // worth. When the prompt and the tools alone fill most of the window (a small local model),
    // the compacted run is still past the threshold, and every step would pay a summary to win back
    // a few hundred tokens. A provider having a bad minute gets the same respite.
    let nextCompactionAt = 0

    // The request the summary covers is sent again right after it.
    const pinnedOf = (messages: ModelMessage[], coveredCount: number): ModelMessage[] => (turnIndex !== undefined && turnIndex < coveredCount ? [messages[turnIndex]] : [])

    // Anthropic binds a thought to everything that came before it and refuses it once the summary has
    // replaced that. The thoughts produced behind the summary are bound to it: they stay.
    const tailOf = (messages: ModelMessage[], { coveredCount, keptUntil }: Compacted): ModelMessage[] =>
        messages.slice(coveredCount).map((message, i) => (bindsThinking && coveredCount + i < keptUntil ? withoutReasoning(message) : message))

    // The SDK hands every step the full list again, so the summary is put back each time.
    const viewOf = (messages: ModelMessage[]): { view: ModelMessage[]; synthetic: number } => {
        if (!compacted) return { view: messages, synthetic: 0 }
        const pinned = pinnedOf(messages, compacted.coveredCount)
        return { view: [compacted.summary, ...pinned, ...tailOf(messages, compacted)], synthetic: 1 + pinned.length }
    }

    return async ({ messages, steps, stepNumber }) => {
        // The opening step reads the history `prepareRunHistory` just compacted, or failed to.
        if (stepNumber === 0) return undefined
        const { view, synthetic } = viewOf(messages)
        const kept = compacted ? repairToolPairs(view) : undefined
        const last = steps.at(-1)?.usage
        const measured = (last?.inputTokens ?? 0) + (last?.outputTokens ?? 0)
        const tokens = Math.max(measured, estimate(asSent(view), true))
        if (tokens < threshold || tokens < nextCompactionAt) return kept

        const cut = cutIndex(asSent(view), charsPerToken)
        const coveredBefore = compacted?.coveredCount ?? 0
        const coveredCount = coveredBefore + cut - synthetic
        const pinned = pinnedOf(messages, coveredCount)
        // A request that stays pinned leaves nothing out of the context: it is not counted among
        // what the summary takes, and a summary that would take nothing else is not paid.
        const messagesCompacted = coveredCount - coveredBefore - (pinned.length - pinnedOf(messages, coveredBefore).length)
        if (messagesCompacted <= 0) return kept

        const checkpointId = newId()
        ctx.writer?.write({ type: 'data-compaction', id: checkpointId, data: { status: 'running' } })
        noteRunActivity(ctx.runId)
        try {
            const call = lastCall?.()
            const summary = await summarizeConversation(ctx, override, view.slice(0, cut), threshold, stepNumber, call ? { call: () => call, conversation: view } : undefined)
            const text = checkedSummary(summary.text, view.slice(compacted ? 1 : 0, cut), { threshold, earlier: compacted ? view[0] : undefined, personal: !ctx.unattended && !ctx.called })
            compacted = { summary: withWorkspaceState(summaryMessageOf(IN_RUN_SUMMARY_PREAMBLE, text), workspaceState), coveredCount, keptUntil: messages.length }
            onSummary?.({ text, lastCovered: messages[coveredCount - 1], coversRequest: coveredCount - 1 === turnIndex, workspaceState })
            const tokensRecovered = Math.max(0, estimate(asSent(view.slice(0, cut))) - estimate([compacted.summary, ...pinned]))
            ctx.writer?.write({ type: 'data-compaction', id: checkpointId, data: { status: 'done', messagesCompacted, tokensRecovered } })
            ctx.logger.info({ agent: ctx.agent.id, session: ctx.sessionId, run: ctx.runId, stepNumber, tokens, messagesCompacted, tokensRecovered, usage: summary.usage }, 'context compacted mid-run')
            const sent = repairToolPairs(viewOf(messages).view)
            nextCompactionAt = estimate(asSent(sent), true) + COMPACTION_TAIL_TOKEN_BUDGET
            return sent
        } catch (error) {
            nextCompactionAt = tokens + COMPACTION_TAIL_TOKEN_BUDGET
            ctx.writer?.write({ type: 'data-compaction', id: checkpointId, data: { status: 'error' } })
            ctx.logger.error({ agent: ctx.agent.id, run: ctx.runId, err: error }, 'mid-run compaction failed')
            return kept
        } finally {
            noteRunActivity(ctx.runId)
        }
    }
}

function toolResultIds(message: ModelMessage): string[] {
    if (!Array.isArray(message.content)) return []
    return (message.content as Array<{ type: string; toolCallId?: string }>).flatMap(part => (part.type === 'tool-result' && part.toolCallId ? [part.toolCallId] : []))
}

// The stored row a summary covers up to. Rows store the run's results under the ids its calls got,
// whatever shape the messages took on the way to the model.
async function throughRowOf(agentId: string, sessionId: string, summary: InRunSummary, requestRow: MessageRow | undefined): Promise<MessageRow | undefined> {
    if (summary.coversRequest) return requestRow
    const ids = new Set(toolResultIds(summary.lastCovered))
    if (ids.size === 0) return undefined
    const checkpoint = await getLatestCheckpoint(agentId, sessionId)
    const rows = await listMessagesAfter(agentId, sessionId, checkpoint ? { id: checkpoint.throughMessageId, createdAt: checkpoint.throughCreatedAt } : undefined)
    return rows.findLast(row => toolResultIds({ role: 'tool', content: JSON.parse(row.contentJson) } as ModelMessage).some(id => ids.has(id)))
}

/**
 * A run that finished keeps its latest summary as the session's checkpoint: without it the next turn
 * reloads everything the summary covered, past the threshold again, and pays for another one. Its
 * request was answered after it, so it is saved with the preamble of a summary taken before a turn.
 */
export async function keepInRunSummary(agentId: string, sessionId: string, summary: InRunSummary, requestRow: MessageRow | undefined): Promise<boolean> {
    const through = await throughRowOf(agentId, sessionId, summary, requestRow)
    if (!through) return false
    await saveCheckpoint(agentId, sessionId, { summaryMessage: withWorkspaceState(summaryMessageOf(SUMMARY_PREAMBLE, summary.text), summary.workspaceState), throughMessageId: through.id, throughCreatedAt: through.createdAt })
    return true
}
