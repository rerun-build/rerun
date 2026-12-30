import { hitlKindOf, type HitlPart } from './chat-hitl.js'
import { QUICK_REPLIES_TOOL } from './chat-quick-replies.js'
import { isToolPart, toolNameOf } from './chat-tool-name.js'

export type UnknownPendingCall = { toolCallId: string; toolName: string; input: Record<string, unknown> }

// The tool call the closing assistant message stopped on, still without a result, when it is no HITL
// this client knows: one an engine newer than the client pauses on. A run that died mid-call ends the
// same way, so the caller only asks once the session says it waits on a human.
export function findUnknownPendingCall(messages: readonly { role: string; parts: readonly unknown[] }[]): UnknownPendingCall | null {
    const last = messages[messages.length - 1]
    if (!last || last.role !== 'assistant') return null
    for (let index = last.parts.length - 1; index >= 0; index--) {
        const part = last.parts[index] as HitlPart
        if (!isToolPart(part)) continue
        const toolName = toolNameOf(part)
        if (toolName === QUICK_REPLIES_TOOL) continue
        if (!part.toolCallId || hitlKindOf(toolName) || part.output !== undefined || part.state === 'output-available' || part.state === 'output-error') return null
        return { toolCallId: part.toolCallId, toolName, input: (part.input ?? part.rawInput ?? {}) as Record<string, unknown> }
    }
    return null
}
