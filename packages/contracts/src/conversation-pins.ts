import { z } from 'zod'

// The most conversations one person keeps at the top of the list, per workspace.
export const CONVERSATION_PINS_MAX = 50

const GENERAL_PREFIX = 'general:'

// What a pin holds: a conversation by its id, a General by its coworker, so the pin outlives a reset of it.
export const conversationPinSchema = z.string().regex(/^(general:)?[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)

export const conversationPinInputSchema = z.object({ pin: conversationPinSchema, pinned: z.boolean() })
export type ConversationPinInput = z.infer<typeof conversationPinInputSchema>

export const conversationPinsSchema = z.object({ pins: z.array(z.string()) })

type PinnableConversation = { id: string; agentId: string; general: boolean }

export const conversationPinOf = ({ id, agentId, general }: PinnableConversation) => (general ? `${GENERAL_PREFIX}${agentId}` : id)

// The ids of the pinned conversations among those given, in the order they were pinned.
export function pinnedConversationIds(pins: readonly string[], conversations: readonly PinnableConversation[]): string[] {
    const idByPin = new Map(conversations.map(conversation => [conversationPinOf(conversation), conversation.id]))
    return pins.flatMap(pin => idByPin.get(pin) ?? [])
}

export function splitConversationPins(pins: readonly string[]): { conversationIds: string[]; generalAgentIds: string[] } {
    return {
        conversationIds: pins.filter(pin => !pin.startsWith(GENERAL_PREFIX)),
        generalAgentIds: pins.filter(pin => pin.startsWith(GENERAL_PREFIX)).map(pin => pin.slice(GENERAL_PREFIX.length)),
    }
}

// A new pin goes last: the list reads in the order the conversations were pinned.
export function withConversationPin(pins: readonly string[], { pin, pinned }: ConversationPinInput): string[] {
    if (!pinned) return pins.filter(kept => kept !== pin)
    return pins.includes(pin) ? [...pins] : [...pins, pin]
}
