import { findPendingHitl, HITL_TOOL_NAMES, type HitlKind } from '@rerun/contracts'
import type { ChatStatus, UIMessage } from 'ai'

// The requests the engine foreman can stop on: every one a coworker can, each answered by a user
// message rather than a tool result.
export type EngineHitlToolName = keyof typeof HITL_TOOL_NAMES

const ENGINE_HITL_TOOLS = new Set<string>(Object.keys(HITL_TOOL_NAMES))

const TOOL_NAME_OF_KIND = Object.fromEntries(Object.entries(HITL_TOOL_NAMES).map(([toolName, kind]) => [kind, toolName])) as Record<HitlKind, EngineHitlToolName>

/** `output` is what the engine added to the card it delivered (the computer card reads its rule from it). */
export type PendingWidget = { toolName: EngineHitlToolName; toolCallId: string; input: unknown; output?: unknown }

// An engine question is drawn after the last message, the way an agent's chat draws its own.
export function isEngineHitl(toolName: string): toolName is EngineHitlToolName {
    return ENGINE_HITL_TOOLS.has(toolName)
}

// A pending question is the only thing left to answer, so the composer steps aside for it. One
// exception, a request drafted for the team: someone already stuck is not left with one button
// between them and the chat.
export function keepsComposer(pending: PendingWidget): boolean {
    return pending.toolName === 'request_feature'
}

/**
 * The engine foreman's question, read by the same rules as a coworker's pending request. The answer
 * is the user message that would follow it, so a live stream has nothing pending yet.
 */
export function findPendingEngineHitl(messages: UIMessage[], status: ChatStatus): PendingWidget | null {
    if (status === 'streaming' || status === 'submitted') return null
    const pending = findPendingHitl(messages)
    if (!pending) return null
    return { toolName: TOOL_NAME_OF_KIND[pending.kind], toolCallId: pending.toolCallId, input: pending.input, output: pending.output }
}
