import { ENGINE_MESSAGE_ID_PREFIX, engineMessageIdOf } from './chat-message-edit.js'
import { QUICK_REPLIES_TOOL } from './chat-quick-replies.js'
import { isToolPart, toolNameOf } from './chat-tool-name.js'
import { isReactionEmoji, toggledReactions, type MessageReaction } from './message-reactions.js'

export const REACT_TOOL = 'react_to_message'

// Who a reaction of the coworker is filed under, beside the ids of the members. A conversation has one
// coworker, so the id names no one in particular.
export const COWORKER_REACTION_ID = 'coworker'

// What these calls do shows elsewhere than in the steps: the buttons under the answer, the emoji under
// the message it was set on.
export function isUndrawnTool(toolName: string): boolean {
    return toolName === QUICK_REPLIES_TOOL || toolName === REACT_TOOL
}

type ReactedMessage = { id: string; role: string; parts: readonly { type: string }[]; metadata?: unknown }

function reactionInputOf(part: { type: string }): { emoji: string; messageId?: string } | null {
    if (!isToolPart(part) || toolNameOf(part) !== REACT_TOOL || part.state !== 'output-available') return null
    const { emoji, messageId } = (part.input ?? {}) as { emoji?: unknown; messageId?: unknown }
    if (typeof emoji !== 'string' || !isReactionEmoji(emoji)) return null
    return { emoji, ...(typeof messageId === 'string' && messageId ? { messageId } : {}) }
}

// An answer that is an emoji and nothing else: once it is set, the thoughts that led to it are no step to show.
export function isReactionAlone(parts: readonly { type: string; text?: string }[]): boolean {
    return parts.some(part => reactionInputOf(part)) && !parts.some(part => (part.type === 'text' ? !!part.text?.trim() : isToolPart(part) && !isUndrawnTool(toolNameOf(part))))
}

// A message keeps the copy made for it while neither changes: a chunk of text streamed below redraws nothing above.
const drawnCopies = new WeakMap<object, { emojis: string; copy: unknown }>()

function withEmojis<M extends ReactedMessage>(message: M, emojis: readonly string[]): M {
    const held = ((message.metadata ?? {}) as { reactions?: MessageReaction[] }).reactions ?? []
    const missing = [...new Set(emojis)].filter(emoji => !held.some(reaction => reaction.emoji === emoji && reaction.memberIds.includes(COWORKER_REACTION_ID)))
    if (missing.length === 0) return message
    const key = missing.join(' ')
    const kept = drawnCopies.get(message)
    if (kept?.emojis === key) return kept.copy as M
    const reactions = missing.reduce((all, emoji) => toggledReactions(all, emoji, COWORKER_REACTION_ID), held)
    const copy = { ...message, metadata: { ...(message.metadata ?? {}), reactions } }
    drawnCopies.set(message, { emojis: key, copy })
    return copy
}

// The messages with the emojis the coworker set while the chat was open, read off its calls. An answer read
// back from the history is left out: its emojis come with the messages they were set on, and its call may
// outlive a message since deleted. A call that names no message is about the one it answers.
export function withCoworkerReactions<M extends ReactedMessage>(messages: M[]): M[] {
    const found = new Map<number, string[]>()
    let answered = -1
    messages.forEach((message, index) => {
        if (message.role === 'user') {
            answered = index
            return
        }
        if (engineMessageIdOf(message.id)) {
            answered = -1
            return
        }
        for (const part of message.parts) {
            const reaction = reactionInputOf(part)
            if (!reaction) continue
            const target = reaction.messageId ? messages.findIndex(({ id }) => id === `${ENGINE_MESSAGE_ID_PREFIX}${reaction.messageId}`) : -1
            const on = reaction.messageId ? target : answered
            if (on >= 0) found.set(on, [...(found.get(on) ?? []), reaction.emoji])
        }
    })
    if (found.size === 0) return messages
    return messages.map((message, index) => withEmojis(message, found.get(index) ?? []))
}
