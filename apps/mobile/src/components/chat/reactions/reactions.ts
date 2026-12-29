import type { ConversationMessageMetadata, MessageReaction } from '@rerun/contracts'
import type { UIMessage } from 'ai'

export function reactionsOf(message: UIMessage): MessageReaction[] {
    return (message.metadata as ConversationMessageMetadata | undefined)?.reactions ?? []
}

export function withReactions(message: UIMessage, reactions: MessageReaction[]): UIMessage {
    const metadata = (message.metadata ?? {}) as ConversationMessageMetadata
    return { ...message, metadata: { ...metadata, reactions } }
}

// What can be done with a message, in the order its menu lists them.
export type MessageAction = 'reply' | 'copy' | 'select' | 'share' | 'edit' | 'regenerate' | 'readAloud' | 'stopReading' | 'copyLink' | 'fork' | 'delete'
