import type { MessageReaction } from '@rerun/contracts'

import type { EngineMessage } from './types'

// `turns` turns back from the end, or from `before`; or `from` a message on, that message included.
export type MessagePageQuery = { turns: number; before?: string } | { from: string }

// `olderCursor` is the id of the first message when older ones exist, null once the page reaches the
// start of the conversation. `reactions`: every reaction of the conversation by row id, from an engine
// that keeps them.
export type EngineMessagePage = { messages: EngineMessage[]; olderCursor: string | null; reactions?: Record<string, MessageReaction[]> }

export const EMPTY_MESSAGE_PAGE: EngineMessagePage = { messages: [], olderCursor: null }

// The page an engine with `messages.page` answers, cut out of the whole conversation an older engine
// sends: it starts on a message of the user, so a tool call never leaves its result on another page.
// Null when `before` or `from` is not in the conversation.
export function pageOfMessages(all: EngineMessage[], query: MessagePageQuery): EngineMessagePage | null {
    if ('from' in query) {
        const at = all.findIndex(message => message.id === query.from)
        if (at < 0) return null
        return { messages: all.slice(at), olderCursor: at > 0 ? all[at].id : null }
    }
    const end = query.before ? all.findIndex(message => message.id === query.before) : all.length
    if (end < 0) return null
    let start = 0
    for (let i = end - 1, seen = 0; i >= 0; i--) {
        if (all[i].role === 'user' && ++seen === query.turns) {
            start = i
            break
        }
    }
    return { messages: all.slice(start, end), olderCursor: start > 0 ? all[start].id : null }
}
