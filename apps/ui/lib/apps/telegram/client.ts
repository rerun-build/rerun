// The Telegram Bot API, the way Telegram talks to it: one bot token per coworker, one method per
// call. No 'server-only': the daily task calls it from Trigger.dev.
//
// Reference: https://core.telegram.org/bots/api. Every answer is `{ ok, result }` or
// `{ ok: false, error_code, description, parameters? }`.

const BASE_URL = 'https://api.telegram.org'
const TIMEOUT_MS = 20_000
// What a bot may download: the Bot API serves no file above it.
export const TELEGRAM_DOWNLOAD_MAX_BYTES = 20 * 1024 * 1024

export class TelegramApiError extends Error {
    constructor(
        readonly method: string,
        readonly status: number,
        readonly description: string,
        // Seconds Telegram asks to wait, on 429.
        readonly retryAfter: number | null = null,
    ) {
        super(`Telegram ${method}: ${status} ${description}`)
        this.name = 'TelegramApiError'
    }
}

// 401: the token was revoked in @BotFather, or never existed. 404 is what an unknown token gets on
// some methods.
export function isDeadToken(err: unknown): boolean {
    return err instanceof TelegramApiError && (err.status === 401 || err.status === 404)
}

// The bot was removed from the chat, blocked by the person, or the chat is gone.
export function isUnreachableChat(err: unknown): boolean {
    return err instanceof TelegramApiError && (err.status === 403 || (err.status === 400 && /chat not found|bot was kicked|not a member/i.test(err.description)))
}

type Answer<T> = { ok: true; result: T } | { ok: false; error_code?: number; description?: string; parameters?: { retry_after?: number } }

async function call<T>(token: string, method: string, body: Record<string, unknown> | FormData = {}): Promise<T> {
    let response: Response
    try {
        response = await fetch(`${BASE_URL}/bot${token}/${method}`, {
            method: 'POST',
            ...(body instanceof FormData ? { body } : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
            signal: AbortSignal.timeout(TIMEOUT_MS),
        })
    } catch (err) {
        throw new TelegramApiError(method, 0, err instanceof Error && err.name === 'TimeoutError' ? 'timeout' : 'network error')
    }
    const answer = (await response.json().catch(() => null)) as Answer<T> | null
    if (!answer) throw new TelegramApiError(method, response.status, `http ${response.status}`)
    if (!answer.ok) throw new TelegramApiError(method, answer.error_code ?? response.status, answer.description ?? 'refused', answer.parameters?.retry_after ?? null)
    return answer.result
}

export type TelegramBotUser = { id: number; is_bot: boolean; first_name: string; username?: string; can_join_groups?: boolean; can_read_all_group_messages?: boolean }

export function getMe(token: string): Promise<TelegramBotUser> {
    return call<TelegramBotUser>(token, 'getMe')
}

// The updates a coworker's bot is sent: messages, its own membership of a group, and a click on a
// button it posted.
const TELEGRAM_ALLOWED_UPDATES = ['message', 'my_chat_member', 'callback_query'] as const

export function setWebhook(token: string, url: string, secretToken: string): Promise<true> {
    return call<true>(token, 'setWebhook', { url, secret_token: secretToken, allowed_updates: TELEGRAM_ALLOWED_UPDATES, drop_pending_updates: true })
}

export function deleteWebhook(token: string): Promise<true> {
    return call<true>(token, 'deleteWebhook', { drop_pending_updates: false })
}

export type TelegramWebhookInfo = { url: string; pending_update_count: number; last_error_date?: number; last_error_message?: string }

export function getWebhookInfo(token: string): Promise<TelegramWebhookInfo> {
    return call<TelegramWebhookInfo>(token, 'getWebhookInfo')
}

// The display name of the bot (its @username never changes): the coworker's.
export function setMyName(token: string, name: string): Promise<true> {
    return call<true>(token, 'setMyName', { name: name.slice(0, 64) })
}

// Where a message goes: a chat, and in a group with topics the topic it answers in.
export type TelegramPlace = { chatId: string; topicId: number }

export type InlineKeyboard = { text: string; callback_data?: string; url?: string }[][]

export type TelegramSentMessage = { message_id: number }

export function sendMessage(token: string, place: TelegramPlace, text: string, options: { replyTo?: number; keyboard?: InlineKeyboard; html?: boolean } = {}): Promise<TelegramSentMessage> {
    return call<TelegramSentMessage>(token, 'sendMessage', {
        chat_id: place.chatId,
        text,
        ...(place.topicId ? { message_thread_id: place.topicId } : {}),
        ...(options.html ? { parse_mode: 'HTML' } : {}),
        ...(options.replyTo ? { reply_parameters: { message_id: options.replyTo, allow_sending_without_reply: true } } : {}),
        ...(options.keyboard ? { reply_markup: { inline_keyboard: options.keyboard } } : {}),
        link_preview_options: { is_disabled: true },
    })
}

// A picture shows in the chat itself, anything else as a file to open.
export function sendFile(token: string, place: TelegramPlace, file: Blob, name: string, options: { asPhoto: boolean; caption?: string }): Promise<TelegramSentMessage> {
    const form = new FormData()
    form.set('chat_id', place.chatId)
    if (place.topicId) form.set('message_thread_id', String(place.topicId))
    if (options.caption) form.set('caption', options.caption.slice(0, 1024))
    form.set(options.asPhoto ? 'photo' : 'document', file, name)
    return call<TelegramSentMessage>(token, options.asPhoto ? 'sendPhoto' : 'sendDocument', form)
}

export function sendChatAction(token: string, place: TelegramPlace, action: 'typing' | 'upload_document'): Promise<true> {
    return call<true>(token, 'sendChatAction', { chat_id: place.chatId, action, ...(place.topicId ? { message_thread_id: place.topicId } : {}) })
}

// One of the emoji Telegram allows as a reaction, or none to clear it.
export function setMessageReaction(token: string, chatId: string, messageId: number, emoji: '👀' | '👌' | '🤔' | null): Promise<true> {
    return call<true>(token, 'setMessageReaction', { chat_id: chatId, message_id: messageId, reaction: emoji ? [{ type: 'emoji', emoji }] : [] })
}

export function answerCallbackQuery(token: string, callbackQueryId: string, text?: string): Promise<true> {
    return call<true>(token, 'answerCallbackQuery', { callback_query_id: callbackQueryId, ...(text ? { text: text.slice(0, 200) } : {}) })
}

export function editMessageReplyMarkup(token: string, chatId: string, messageId: number): Promise<unknown> {
    return call<unknown>(token, 'editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } })
}

type TelegramFile = { file_id: string; file_size?: number; file_path?: string }

// A file a message carries, streamed from Telegram's servers. The URL holds the token: it is never
// logged nor handed on.
export async function downloadFile(token: string, fileId: string, signal?: AbortSignal): Promise<{ body: ReadableStream<Uint8Array>; size: number | null }> {
    const file = await call<TelegramFile>(token, 'getFile', { file_id: fileId })
    if (!file.file_path) throw new TelegramApiError('getFile', 400, 'file is too big')
    let response: Response
    try {
        response = await fetch(`${BASE_URL}/file/bot${token}/${file.file_path}`, { signal: signal ?? AbortSignal.timeout(60_000) })
    } catch (err) {
        throw new TelegramApiError('downloadFile', 0, err instanceof Error && err.name === 'TimeoutError' ? 'timeout' : 'network error')
    }
    if (!response.ok || !response.body) throw new TelegramApiError('downloadFile', response.status, `http ${response.status}`)
    const length = Number(response.headers.get('content-length'))
    return { body: response.body, size: Number.isFinite(length) && length > 0 ? length : (file.file_size ?? null) }
}

// What BotFather hands out: the bot's id, a colon, then a secret of letters, digits, `-` and `_`.
const TOKEN_PATTERN = /(?<![\d:])(\d{5,16}:[A-Za-z0-9_-]{30,64})(?![A-Za-z0-9_-])/

// The token in what was pasted: BotFather's whole message, or the token alone.
export function tokenIn(pasted: string): string | null {
    return TOKEN_PATTERN.exec(pasted)?.[1] ?? null
}
