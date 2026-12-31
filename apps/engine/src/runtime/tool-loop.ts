import { logger } from '../lib/logger.js'

// A model that sends the same call and gets the same answer this many times in a row will not get
// out of it on its own: weak models were seen doing it hundreds of times (RER-817).
export const TOOL_LOOP_LIMIT = 20

// Matched by `TOOL_LOOP` of @rerun/contracts, which the chat reads the stored error with.
export class ToolLoopError extends Error {
    constructor(readonly toolName: string) {
        super(`Stopped: the coworker called ${toolName} ${TOOL_LOOP_LIMIT} times in a row with the same input and got the same answer each time.`)
        this.name = 'ToolLoopError'
    }
}

type ToolChunk = { type: string; toolCallId?: string; toolName?: string; input?: unknown; output?: unknown; error?: unknown; preliminary?: boolean; invalid?: boolean; providerExecuted?: boolean }
type ToolCallFinish = { success: boolean; toolCall: { toolName: string; input: unknown }; error?: unknown }

function answerOf(chunk: ToolChunk): string {
    if (chunk.type === 'tool-error') return `error:${chunk.error instanceof Error ? chunk.error.message : JSON.stringify(chunk.error)}`
    return `result:${JSON.stringify(chunk.output)}`
}

// Counted on the results as they come back, so a single step that streams thousands of identical
// calls is stopped in its middle, not only once it ends. `stop` is called once, on the 20th.
export function toolLoopGuard(stop: (loop: ToolLoopError) => void, context: Record<string, unknown> = {}) {
    let previous: string | null = null
    let streak = 0
    // The SDK gives the result of a tool it was not told about (a search xAI runs) without its input (RER-2062).
    const ranByProvider = new Map<string, unknown>()
    const seen = (chunk: ToolChunk): void => {
        // A call its tool's schema refuses never runs: its `tool-error` skips `onChunk`, only the call is seen.
        if (chunk.type === 'tool-call' && chunk.invalid) return seen({ ...chunk, type: 'tool-error' })
        if (chunk.type === 'tool-call' && chunk.providerExecuted && chunk.toolCallId) ranByProvider.set(chunk.toolCallId, chunk.input)
        if (chunk.type !== 'tool-result' && chunk.type !== 'tool-error') return
        if (chunk.preliminary) return
        const input = chunk.input ?? ranByProvider.get(chunk.toolCallId ?? '')
        ranByProvider.delete(chunk.toolCallId ?? '')
        const key = `${chunk.toolName}\u0000${JSON.stringify(input)}\u0000${answerOf(chunk)}`
        streak = key === previous ? streak + 1 : 1
        previous = key
        if (streak !== TOOL_LOOP_LIMIT) return
        const loop = new ToolLoopError(chunk.toolName ?? 'a tool')
        logger.warn({ ...context, tool: loop.toolName }, 'the same tool call came back with the same answer too many times, run stopped')
        stop(loop)
    }
    return {
        seen,
        // A tool that throws never reaches `onChunk`: its failure is only told here.
        onToolCallFinish(event: ToolCallFinish): void {
            if (!event.success) seen({ type: 'tool-error', toolName: event.toolCall.toolName, input: event.toolCall.input, error: event.error })
        },
    }
}
