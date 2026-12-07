import type { ModelMessage } from 'ai'
import { COMPACTION_PRUNE_OUTPUT_CHAR_THRESHOLD } from './config.js'
import { TOOL_RESULT_READ_TOOL } from '../../tools/builtin/tool-result-file.js'

type ToolResultOutput = { type: string; value?: unknown; reason?: string }
type ToolResultPart = { type: 'tool-result'; toolCallId: string; toolName: string; output: ToolResultOutput; providerOptions?: unknown }

function isToolResultPart(part: unknown): part is ToolResultPart {
    return !!part && typeof part === 'object' && (part as { type?: unknown }).type === 'tool-result'
}

function outputSize(output: ToolResultOutput): number {
    if (output.type === 'text' || output.type === 'error-text') return typeof output.value === 'string' ? output.value.length : 0
    return JSON.stringify(output.value ?? output.reason ?? '').length
}

function prunablePart(part: ToolResultPart): boolean {
    if (part.output.type !== 'text' && part.output.type !== 'json' && part.output.type !== 'content') return false
    return outputSize(part.output) > COMPACTION_PRUNE_OUTPUT_CHAR_THRESHOLD
}

type SavedCopy = { path: string; pointer: string }

// Where a paid answer, a page or a cut tool result is saved whole, if it is.
function savedCopyOf(output: ToolResultOutput): SavedCopy | undefined {
    const value = output.value as { saved?: unknown } | string | undefined
    const page = typeof value === 'string' ? /Saved whole: (\.rerun\/pages\/\S+)/.exec(value)?.[1] : undefined
    if (page) return { path: page, pointer: `; the whole page is saved at ${page}, read or grep it` }
    // The last one: the head of a cut result can quote the note of another one, a run read by team_get_run.
    const cut = typeof value === 'string' ? [...value.matchAll(/saved at (\.rerun\/tool-results\/[\w.-]+\.txt)/g)].at(-1)?.[1] : undefined
    if (cut) return { path: cut, pointer: `; the whole result is saved at ${cut}, read it with ${TOOL_RESULT_READ_TOOL}` }
    const answer = typeof value === 'string' ? /"saved":"(\.rerun\/paid-data\/[^"]+)"/.exec(value)?.[1] : typeof value?.saved === 'string' ? value.saved : undefined
    return answer ? { path: answer, pointer: `; the whole answer is saved at ${answer}, read it with paid_data_read` } : undefined
}

// A paid answer, a page or a cut tool result saved whole stays reachable once its result is pruned: the pointer survives.
export function savedPointerOf(output: ToolResultOutput): string {
    return savedCopyOf(output)?.pointer ?? ''
}

export type PruneResult = { messages: ModelMessage[]; prunedCount: number; prunedChars: number }

export function pruneToolOutputs(messages: ModelMessage[], tailStart: number): PruneResult {
    let prunedCount = 0
    let prunedChars = 0
    const seen = new Map<string, number>()

    const out = messages.map((message, index) => {
        if (index >= tailStart) return message
        const content = message.content as unknown
        if (!Array.isArray(content)) return message

        let changed = false
        const parts = content.map(part => {
            if (!isToolResultPart(part) || !prunablePart(part)) return part
            const size = outputSize(part.output)
            const dedupKey = `${part.toolName}:${size}:${JSON.stringify(part.output.value ?? '').slice(0, 256)}`
            const firstAt = seen.get(dedupKey)
            const pointer = savedPointerOf(part.output)
            const value = `${typeof firstAt === 'number' ? `[pruned] ${part.toolName} output (~${size} chars) — duplicate of an earlier identical result` : `[pruned] ${part.toolName} output (~${size} chars) elided to save context`}${pointer}`
            if (typeof firstAt !== 'number') seen.set(dedupKey, index)
            changed = true
            prunedCount += 1
            prunedChars += size
            return { type: 'tool-result', toolCallId: part.toolCallId, toolName: part.toolName, output: { type: 'text', value } }
        })

        return changed ? ({ ...message, content: parts } as ModelMessage) : message
    })

    return { messages: out, prunedCount, prunedChars }
}

export type SavedResultsPruned = { messages: ModelMessage[]; lastTurnChars: number }

// The browser's answer carries the links of the page and the path of its screenshot, which the saved
// HTML does not: it stays whole.
const KEPT_WHOLE_TOOLS = new Set(['browser_navigate'])

export type SavedResultsOptions = {
    // Whether a copy is still on disk: the folders are pruned past 30 days or 200 MB.
    exists: (path: string) => boolean
    // A run that carries on a turn (a backup taking over, a run resumed) reads its own results whole.
    keepLastTurn?: boolean
}

/**
 * The results of earlier turns that have a whole copy saved (a page, a cut result, a paid answer) go
 * as their pointer: the model reads the copy again when it needs it, and every later call stops
 * paying for them. A result with no copy stays whole, so a tool (a paid one included) is never called
 * again for what it already answered. Once a turn is over its results are replaced for good, so the
 * history changes once, at the next turn, and the provider's cache holds what follows.
 * `lastTurnChars` is what went from the turn after the last request, which its run still sent whole.
 */
export function withSavedResultsAsPointers(messages: ModelMessage[], { exists, keepLastTurn = false }: SavedResultsOptions): SavedResultsPruned {
    let lastRequest = -1
    // A page is saved once per address: read again later, its copy is the later read, so only the
    // latest result that points at a copy may stand for it.
    const latestAt = new Map<string, number>()
    messages.forEach((message, index) => {
        if (message.role === 'user') lastRequest = index
        if (Array.isArray(message.content)) for (const part of message.content as unknown[]) if (isToolResultPart(part)) {
            const copy = savedCopyOf(part.output)
            if (copy) latestAt.set(copy.path, index)
        }
    })
    let lastTurnChars = 0
    const out = messages.map((message, index) => {
        if (!Array.isArray(message.content) || (keepLastTurn && index > lastRequest)) return message
        let changed = false
        const parts = (message.content as unknown[]).map(part => {
            if (!isToolResultPart(part) || !prunablePart(part) || KEPT_WHOLE_TOOLS.has(part.toolName)) return part
            const copy = savedCopyOf(part.output)
            if (!copy || latestAt.get(copy.path) !== index || !exists(copy.path)) return part
            const pointer = copy.pointer
            const size = outputSize(part.output)
            if (index > lastRequest) lastTurnChars += size
            changed = true
            return { type: 'tool-result', toolCallId: part.toolCallId, toolName: part.toolName, output: { type: 'text', value: `[${part.toolName} output of ~${size} chars, read in an earlier turn${pointer}]` } }
        })
        return changed ? ({ ...message, content: parts } as ModelMessage) : message
    })
    return { messages: out, lastTurnChars }
}
