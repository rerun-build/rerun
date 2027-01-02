import { isContextPart, parseThreadNote, type MessageAuthor } from '@rerun/contracts'
import type { ModelMessage } from 'ai'

type AuthoredRow = { role: string; authorId: string | null; authorName: string | null }

// One person talking needs no signature, and leaving their messages untouched keeps the cached
// prompt prefix of every solo conversation exactly as it was.
export function isSharedConversation(authorIds: Iterable<string>): boolean {
    return new Set(authorIds).size > 1
}

function senderTag(name: string): string {
    return `<sender>${name.replace(/[<>]/g, '')}</sender>`
}

// A note the coworker posted from another conversation is its own, whoever asked for it: never signed.
export function signText(text: string, author: Pick<MessageAuthor, 'name'> | null | undefined): string {
    return author?.name && !parseThreadNote(text) ? `${senderTag(author.name)}\n${text}` : text
}

// The words the person typed are the first text part that is not context: the state of the
// workspace the engine puts before them and the context it appends after them are not theirs. Every rewrite of a turn goes through here, so the turn sent and its replay are
// rewritten in the same place.
export function rewriteUserWords(message: ModelMessage, rewrite: (text: string) => string): ModelMessage {
    if (message.role !== 'user') return message
    if (typeof message.content === 'string') {
        const text = rewrite(message.content)
        return text === message.content ? message : { ...message, content: text }
    }
    const first = message.content.findIndex(part => part.type === 'text' && !isContextPart(part))
    if (first < 0) return message
    const part = message.content[first]
    if (part.type !== 'text') return message
    const text = rewrite(part.text)
    if (text === part.text) return message
    return { ...message, content: message.content.map((p, i) => (i === first ? { ...part, text } : p)) }
}

export function signHistoryMessage(message: ModelMessage, row: AuthoredRow): ModelMessage {
    if (row.role !== 'user' || !row.authorName) return message
    const author = { name: row.authorName }
    return rewriteUserWords(message, text => signText(text, author))
}
