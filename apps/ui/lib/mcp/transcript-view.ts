import type { HistoryMessage } from '@/lib/chat/engine-history'
import { asNumber, clamp } from '@/lib/mcp/args'
import { DEFAULT_CONVERSATION_MESSAGES, MAX_CONVERSATION_MESSAGES } from '@/lib/mcp/conversation-tools'
import { truncateField } from '@/lib/mcp/truncate'

const asJson = (value: unknown) => (value === undefined ? null : typeof value === 'string' ? value : JSON.stringify(value))

// A tool call's input and result are unbounded: a preview, the way get_run hands them back.
function messageView(message: HistoryMessage) {
    const text = message.parts.flatMap(part => (part.type === 'text' ? [part.text] : [])).join('\n\n')
    const toolCalls = message.parts.flatMap(part =>
        part.type.startsWith('tool-') && 'toolCallId' in part
            ? [{ toolCallId: part.toolCallId, tool: part.toolName, state: part.state, input: truncateField(asJson(part.input)), ...(part.output !== undefined ? { result: truncateField(asJson(part.output)) } : {}), ...(part.errorText ? { error: truncateField(part.errorText) } : {}) }]
            : []
    )
    return {
        id: message.id,
        role: message.role,
        ...(message.metadata?.createdAt ? { createdAt: message.metadata.createdAt } : {}),
        ...(message.metadata?.authorId ? { authorId: message.metadata.authorId } : {}),
        ...(message.metadata?.relayedBy ? { relayedBy: message.metadata.relayedBy } : {}),
        text,
        ...(toolCalls.length > 0 ? { toolCalls } : {}),
    }
}

// The page of a conversation an assistant reads: the last `limit` messages before `before`, and the
// position to pass back for the page before when older ones remain.
export function transcriptPage(messages: HistoryMessage[], args: Record<string, unknown>) {
    const limit = clamp(asNumber(args.limit), DEFAULT_CONVERSATION_MESSAGES, MAX_CONVERSATION_MESSAGES)
    const requested = asNumber(args.before)
    const end = requested === undefined ? messages.length : Math.min(Math.max(0, Math.trunc(requested)), messages.length)
    const start = Math.max(0, end - limit)
    return { total: messages.length, from: start, messages: messages.slice(start, end).map(messageView), before: start > 0 ? start : null }
}
