import type { WhatsappMessageType } from './chat-access'

// The chats of a number as the admin picks the ones a coworker reads. Linkup's list_inbox for
// WhatsApp is documented loosely (docs.linkupapi.com, list-inbox and manage-whatsapp): every field is
// read defensively, and what it does not give is left out rather than guessed.

// `masked`: no coworker of the number reads this chat, so its last message never left the server.
export type WhatsappMessage = { author?: string; text: string; type?: WhatsappMessageType; at: string | null; masked?: true }

// A contact's `name` falls back to its number; a group's is empty when WhatsApp gives none.
export type WhatsappChat = { id: string; name: string; kind: 'group' | 'contact'; unread?: number; last?: WhatsappMessage }

export type InboxPage = { conversations?: unknown; next_cursor?: unknown }

type InboxConversation = {
    conversation_id?: unknown
    is_group_chat?: unknown
    is_group?: unknown
    title?: unknown
    participant?: { name?: unknown } | null
    unread?: unknown
    last_message?: { text?: unknown; has_attachments?: unknown; time?: unknown; sender?: { name?: unknown; is_me?: unknown } | null } | null
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

function isGroupChatId(chatId: string): boolean {
    return chatId.endsWith('@g.us')
}

function numberOfChat(chatId: string): string {
    const digits = chatId.split('@')[0]?.replace(/\D/g, '')
    return digits && !isGroupChatId(chatId) ? `+${digits}` : ''
}

// A chat named only by its id: one a coworker reads that is not among the recent ones.
export function bareChat(chatId: string): WhatsappChat {
    return { id: chatId, name: numberOfChat(chatId), kind: isGroupChatId(chatId) ? 'group' : 'contact' }
}

function lastMessageOf(conversation: InboxConversation, group: boolean): WhatsappMessage | undefined {
    const last = conversation.last_message
    if (!last || typeof last !== 'object') return undefined
    const time = typeof last.time === 'number' ? last.time : Number.NaN
    const author = group && last.sender?.is_me !== true ? text(last.sender?.name) : ''
    return {
        text: text(last.text),
        ...(last.has_attachments === true ? {} : { type: 'text' as const }),
        ...(author ? { author } : {}),
        at: Number.isFinite(time) ? new Date(time).toISOString() : null,
    }
}

function chatOfInbox(raw: unknown): WhatsappChat | null {
    if (!raw || typeof raw !== 'object') return null
    const conversation = raw as InboxConversation
    const id = text(conversation.conversation_id)
    if (!id) return null
    const group = conversation.is_group_chat === true || conversation.is_group === true || isGroupChatId(id)
    const name = (group ? text(conversation.title) : '') || text(conversation.participant?.name) || numberOfChat(id)
    const unread = typeof conversation.unread === 'number' && conversation.unread > 0 ? conversation.unread : undefined
    const last = lastMessageOf(conversation, group)
    return { id, name, kind: group ? 'group' : 'contact', ...(unread ? { unread } : {}), ...(last ? { last } : {}) }
}

export function chatsOfInbox(page: InboxPage): WhatsappChat[] {
    return Array.isArray(page.conversations) ? page.conversations.flatMap(raw => chatOfInbox(raw) ?? []) : []
}

// A chat no coworker of the number reads keeps its name, time and unread count; its words stay here.
export function maskedChat(chat: WhatsappChat): WhatsappChat {
    return chat.last ? { ...chat, last: { text: '', at: chat.last.at, masked: true } } : chat
}
