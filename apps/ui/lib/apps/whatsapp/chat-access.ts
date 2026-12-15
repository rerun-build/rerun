import { baseMime, isAudioAttachment } from '@/lib/apps/attachments'
import type { LinkupAttachment } from '@/lib/apps/linkup/envelope'
import type { InboxPage } from './inbox'

// What one coworker reads and does on a WhatsApp number (RER-1062), held on the line that gives it
// the number and applied by the hub, never left to the coworker's instructions: a chat it does not
// read neither wakes it nor answers its tools, and a coworker that only reads cannot send.

export const MESSAGE_TYPES = ['text', 'voice', 'document', 'image'] as const
export type WhatsappMessageType = (typeof MESSAGE_TYPES)[number]

// Two ways to give chats: `chats` lists the only ones it reads, picked one by one, and those send
// their messages to it; with `chats: null` it reads every chat but the `hidden` ones, new ones
// included. An empty `keywords` or `types` lets every message through.
export type WhatsappChatAccess = { chats: string[] | null; hidden: string[]; keywords: string[]; types: WhatsappMessageType[]; readOnly: boolean }

export const OPEN_ACCESS: WhatsappChatAccess = { chats: null, hidden: [], keywords: [], types: [], readOnly: false }

export const MAX_ALLOWED_CHATS = 500
export const MAX_KEYWORDS = 20
export const MAX_KEYWORD_LENGTH = 40

export const CHAT_ACCESS_COLUMNS = ['allowed_chats', 'hidden_chats', 'wake_keywords', 'wake_types', 'read_only'] as const

export type ChatAccessRow = { allowed_chats: string[] | null; hidden_chats: string[]; wake_keywords: string[]; wake_types: string[]; read_only: boolean }

function isMessageType(value: string): value is WhatsappMessageType {
    return (MESSAGE_TYPES as readonly string[]).includes(value)
}

export function accessOfRow(row: ChatAccessRow): WhatsappChatAccess {
    return { chats: row.allowed_chats, hidden: row.hidden_chats, keywords: row.wake_keywords, types: row.wake_types.filter(isMessageType), readOnly: row.read_only }
}

export function rowOfAccess(access: WhatsappChatAccess): ChatAccessRow {
    return { allowed_chats: access.chats, hidden_chats: access.chats === null ? access.hidden : [], wake_keywords: access.keywords, wake_types: access.types, read_only: access.readOnly }
}

// Lowercase, without accents: "Delivery" matches "delivery", a word typed without its accents matches the accented one.
function folded(text: string): string {
    return text
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase()
}

// Saved as typed, trimmed, without a second spelling of the same word: matching folds both sides.
export function normalizedKeywords(keywords: string[]): string[] {
    const kept = new Map<string, string>()
    for (const word of keywords.map(keyword => keyword.trim().slice(0, MAX_KEYWORD_LENGTH))) {
        if (word && !kept.has(folded(word))) kept.set(folded(word), word)
    }
    return [...kept.values()].slice(0, MAX_KEYWORDS)
}

// Whether some chat is kept from the coworker: only then does a call have to say which chats it names.
export function keepsChats(access: WhatsappChatAccess): boolean {
    return access.chats !== null || access.hidden.length > 0
}

// A chat nobody can name is kept out as soon as some chat is.
export function readsChat(access: WhatsappChatAccess, chatId: string | null): boolean {
    if (!keepsChats(access)) return true
    if (chatId === null) return false
    return access.chats === null ? !access.hidden.includes(chatId) : access.chats.includes(chatId)
}

// --- Waking ---

export type InboundMessage = { chatId: string | null; type: WhatsappMessageType | null; text: string }

// What a message is, from its files: none is a text. A video, a sticker or a location is none of the
// kinds offered, so it only passes a coworker that lets every kind through.
export function messageTypeOf(attachments: LinkupAttachment[]): WhatsappMessageType | null {
    const [first] = attachments
    if (!first) return 'text'
    if (isAudioAttachment(first)) return 'voice'
    const mime = baseMime(first.mime_type)
    if (first.type === 'image' || first.type === 'gif' || mime?.startsWith('image/')) return 'image'
    if (first.type === 'file' || mime?.startsWith('application/') || mime?.startsWith('text/')) return 'document'
    return null
}

// What can be told before the voice notes are transcribed: the chat and the kind of message.
export function wakesOnChatAndType(access: WhatsappChatAccess, message: InboundMessage): boolean {
    if (!readsChat(access, message.chatId)) return false
    return access.types.length === 0 || (message.type !== null && access.types.includes(message.type))
}

// `text` holds the message, its caption and the transcript of its voice notes.
export function wakesOnKeywords(access: WhatsappChatAccess, text: string): boolean {
    if (access.keywords.length === 0) return true
    const haystack = folded(text)
    return access.keywords.some(word => haystack.includes(folded(word)))
}

// --- Tools ---

function directChatOf(phoneNumber: string): string | null {
    const digits = phoneNumber.replace(/\D/g, '')
    return digits ? `${digits}@s.whatsapp.net` : null
}

// Every chat a call reads or writes in: Linkup does not say which of a conversation_id and a number
// wins when a call gives both, so both are checked. A value of another shape names a chat nobody can
// tell. A call by message_id alone names none: such an id is only ever learnt from a chat the
// coworker reads, its wake-ups and reads being filtered.
export function chatsOfToolParams(params: Record<string, unknown>): string[] | 'unreadable' {
    const chats: string[] = []
    const { conversation_id: conversationId, phone_number: phoneNumber } = params
    if (conversationId !== undefined) {
        if (typeof conversationId !== 'string' || !conversationId) return 'unreadable'
        chats.push(conversationId)
    }
    if (phoneNumber !== undefined) {
        const direct = typeof phoneNumber === 'string' ? directChatOf(phoneNumber) : null
        if (!direct) return 'unreadable'
        chats.push(direct)
    }
    return chats
}

export const REPLIES_OFF_REFUSAL = 'The user set you to read this WhatsApp number only: you cannot send, react, or change a chat on it. Nothing was sent. If something calls for an answer, tell the user instead.'
export const CLOSED_CHAT_REFUSAL = 'This WhatsApp chat is closed to you: the user keeps it private. Nothing was read or sent. Work only with the chats whatsapp_pro_list_conversations gives you.'

// Why a call is refused before it reaches WhatsApp, or null. A tool that does not say it only reads
// counts as one that writes, so a tool added later is closed to a read-only coworker until it says so.
export function chatAccessRefusal(tool: { reads?: true }, params: Record<string, unknown>, access: WhatsappChatAccess): string | null {
    if (access.readOnly && !tool.reads) return REPLIES_OFF_REFUSAL
    if (!keepsChats(access)) return null
    const chats = chatsOfToolParams(params)
    return chats === 'unreadable' || chats.some(chatId => !readsChat(access, chatId)) ? CLOSED_CHAT_REFUSAL : null
}

function conversationIdOf(conversation: unknown): string | null {
    const id = conversation && typeof conversation === 'object' ? (conversation as { conversation_id?: unknown }).conversation_id : null
    return typeof id === 'string' ? id : null
}

type VisiblePage = { conversations: unknown[]; next_cursor: string | null }

// One page of chats as the coworker may see it. An answer of an unknown shape shows nothing rather
// than everything; the total is left out, as it counts the private chats too.
function visiblePage(result: unknown, access: WhatsappChatAccess): VisiblePage {
    const page = (result && typeof result === 'object' ? result : {}) as InboxPage
    const conversations = Array.isArray(page.conversations) ? page.conversations.filter(conversation => readsChat(access, conversationIdOf(conversation))) : []
    return { conversations, next_cursor: typeof page.next_cursor === 'string' && page.next_cursor ? page.next_cursor : null }
}

export function visibleToolResult(toolName: string, result: unknown, access: WhatsappChatAccess): unknown {
    if (toolName !== 'list_conversations' || !keepsChats(access)) return result
    return visiblePage(result, access)
}

const MAX_LIST_PAGES = 3

// The chats list of a coworker kept from some chats: further pages are read until it holds as many
// chats as asked, so a coworker given a few quiet groups on a busy number does not get an empty
// page and conclude it has nothing.
export async function listVisibleConversations(fetchPage: (params: Record<string, unknown>) => Promise<unknown>, params: Record<string, unknown>, access: WhatsappChatAccess): Promise<VisiblePage> {
    const wanted = typeof params.count === 'number' ? params.count : 20
    const conversations: unknown[] = []
    let cursor = typeof params.cursor === 'string' ? params.cursor : null
    for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
        const visible = visiblePage(await fetchPage({ ...params, ...(cursor ? { cursor } : {}) }), access)
        conversations.push(...visible.conversations)
        cursor = visible.next_cursor
        if (!cursor || conversations.length >= wanted) break
    }
    return { conversations, next_cursor: cursor }
}
