import { z } from 'zod'

import { engineMessageIdOf } from './chat-message-edit.js'
import { STICKER_EMOJI_PATTERN } from './coworker-look.js'

// The reactions a message bar offers first, in its order: the app and the web name each by its key.
export const QUICK_REACTIONS = [
    { emoji: '👍', key: 'thumbsUp' },
    { emoji: '👎', key: 'thumbsDown' },
    { emoji: '❤️', key: 'heart' },
    { emoji: '😂', key: 'laugh' },
    { emoji: '😮', key: 'surprise' },
    { emoji: '😢', key: 'sad' },
    { emoji: '🙏', key: 'thanks' },
    { emoji: '🔥', key: 'fire' },
    { emoji: '🎉', key: 'party' },
] as const

export type QuickReactionKey = (typeof QUICK_REACTIONS)[number]['key']

// An emoji with its skin tone or its joined family stays one reaction: a few code points, never words.
export const REACTION_EMOJI_MAX_LENGTH = 32

// One emoji under a message, and the members who set it, the first one first.
export const messageReactionSchema = z.object({ emoji: z.string().min(1).max(REACTION_EMOJI_MAX_LENGTH), memberIds: z.array(z.string()) })
export type MessageReaction = z.infer<typeof messageReactionSchema>

// `reacted`: the person sets the emoji, or takes theirs back. The answer is every reaction of the message.
export const setMessageReactionSchema = z.object({ emoji: z.string().min(1).max(REACTION_EMOJI_MAX_LENGTH), reacted: z.boolean() })
export const messageReactionsSchema = z.object({ reactions: z.array(messageReactionSchema) })

// A reaction is one emoji, never text, the same as a sticker's: a flag or a keycap included. The hub and
// the engine check it before they store one.
export function isReactionEmoji(text: string): boolean {
    return text.length <= REACTION_EMOJI_MAX_LENGTH && STICKER_EMOJI_PATTERN.test(text)
}

// The person's reaction set or taken back, the others as they were: the list the screen shows until the
// hub answers with its own.
export function toggledReactions(reactions: readonly MessageReaction[], emoji: string, memberId: string): MessageReaction[] {
    const held = reactions.find(reaction => reaction.emoji === emoji)
    if (!held) return [...reactions, { emoji, memberIds: [memberId] }]
    const memberIds = held.memberIds.includes(memberId) ? held.memberIds.filter(id => id !== memberId) : [...held.memberIds, memberId]
    return memberIds.length === 0 ? reactions.filter(reaction => reaction.emoji !== emoji) : reactions.map(reaction => (reaction.emoji === emoji ? { emoji, memberIds } : reaction))
}

// One emoji under a message, as the person sees it: how many set it, and whether they are one of them.
export type ReactionChip = { emoji: string; count: number; mine: boolean }

export function reactionChipsOf(reactions: readonly MessageReaction[], memberId: string | null): ReactionChip[] {
    return reactions.map(({ emoji, memberIds }) => ({ emoji, count: memberIds.length, mine: memberId !== null && memberIds.includes(memberId) }))
}

type WithMetadata = { id: string; metadata?: unknown }

// The messages a chat holds, each with its reactions as a page of the conversation names them all
// (`byMessage`, by message id): set, changed or taken back since they were read. A message still being
// written keeps what it has; one unchanged stays the same object.
export function withConversationReactions<M extends WithMetadata>(messages: readonly M[], byMessage: Readonly<Record<string, MessageReaction[]>>): M[] {
    return messages.map(message => {
        if (!engineMessageIdOf(message.id)) return message
        const { reactions: held, ...rest } = (message.metadata ?? {}) as { reactions?: MessageReaction[] }
        const now = byMessage[message.id]
        if (JSON.stringify(held ?? []) === JSON.stringify(now ?? [])) return message
        return { ...message, metadata: now ? { ...rest, reactions: now } : rest }
    })
}
