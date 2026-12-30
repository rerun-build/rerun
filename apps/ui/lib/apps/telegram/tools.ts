import { fetchRawFile } from '@/lib/engine/client'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { AppToolRefusal, type AppScope, type AppTool, type AppToolContext } from '../tools'
import { TelegramApiError, isUnreachableChat, sendFile, sendMessage, type TelegramPlace } from './client'
import { openBotToken } from './connections'
import { telegramMessages } from './html'
import type { QuotaAction } from './quotas'

// What a coworker does on Telegram besides answering the chat it was written in, which the hub sends
// on its own. A bot only reaches the chats that wrote to it first or added it: they are the ones
// app_connection_chats keeps.

export const TELEGRAM_SCOPES = {
    files: { summary: 'sending a file of your folder to a Telegram chat' },
} satisfies Record<string, AppScope>

export type TelegramTool = AppTool<QuotaAction, keyof typeof TELEGRAM_SCOPES>

// What a bot may send as a document, and as a picture shown in the chat.
const MAX_FILE_BYTES = 50 * 1024 * 1024
const MAX_PHOTO_BYTES = 10 * 1024 * 1024
const PHOTO_NAME = /\.(jpe?g|png|webp)$/i

const chat = { type: 'string', description: 'The chat: its id or its name, as list_chats gives them. You only reach chats that wrote to you or added you, and channels that made you an administrator.' }
const topic = { type: 'string', description: 'In a group with topics, the topic’s name or id, as list_chats gives them' }

type ChatRow = { chat_id: string; topic_id: number; kind: string; title: string; topic_title: string | null; left_at: string | null; last_message_at: string }

const CHAT_COLUMNS = ['chat_id', 'topic_id', 'kind', 'title', 'topic_title', 'left_at', 'last_message_at'] as const

async function botTokenOf(context: AppToolContext): Promise<string> {
    const { data } = await selectMaybeSingle(createServiceRoleClient(), 'app_connections', ['provider_credentials'] as const, { id: context.connectionId })
    const token = openBotToken(data?.provider_credentials ?? null)
    if (!token) throw new AppToolRefusal('Your Telegram bot is not connected: an admin has to paste its token again. Nothing was sent.')
    return token
}

async function chatsOf(context: AppToolContext): Promise<ChatRow[]> {
    const { data } = await selectMany(createServiceRoleClient(), 'app_connection_chats', CHAT_COLUMNS, { connection_id: context.connectionId }, { column: 'last_message_at', ascending: false }, 200)
    return data ?? []
}

const plain = (value: string) => value.trim().toLowerCase().replace(/^[@#]/, '')

// The chat and topic a call names, among the ones the bot was written in.
async function placeOf(context: AppToolContext, params: Record<string, unknown>): Promise<TelegramPlace> {
    const asked = plain(String(params.chat ?? ''))
    const askedTopic = params.topic === undefined ? null : plain(String(params.topic))
    const chats = (await chatsOf(context)).filter(row => !row.left_at)
    const inChat = chats.filter(row => row.chat_id === asked || plain(row.title) === asked)
    if (inChat.length === 0) throw new AppToolRefusal('You are not in a Telegram chat by that name. Call list_chats: you can only write to a chat that wrote to you first or added you, or to a channel that made you an administrator. Nothing was sent.')
    // Two people with the same name each have a private chat by that name.
    if (new Set(inChat.map(row => row.chat_id)).size > 1) throw new AppToolRefusal('Several of your Telegram chats have that name. Call list_chats and use the chat_id of the one you mean. Nothing was sent.')
    if (askedTopic === null) return { chatId: inChat[0].chat_id, topicId: inChat.find(row => row.topic_id === 0) ? 0 : inChat[0].topic_id }
    const inTopic = inChat.find(row => String(row.topic_id) === askedTopic || (row.topic_title && plain(row.topic_title) === askedTopic))
    if (!inTopic) throw new AppToolRefusal('There is no topic by that name in that chat among the ones you were written in. Call list_chats. Nothing was sent.')
    return { chatId: inTopic.chat_id, topicId: inTopic.topic_id }
}

// Telegram's own words for a call it refuses, said the way the coworker can act on.
function refusalOf(err: unknown): never {
    if (isUnreachableChat(err)) throw new AppToolRefusal('You were removed from that chat, or the person blocked you. Nothing was sent.')
    if (err instanceof TelegramApiError && err.status === 429) throw new AppToolRefusal(`Telegram asked you to slow down. Wait ${err.retryAfter ?? 30} seconds before the next Telegram call.`)
    throw err
}

// Telegram refuses as a picture one that is very long or very large: it still goes as a file.
async function sendAsSeen(token: string, place: TelegramPlace, blob: Blob, name: string, caption?: string): Promise<void> {
    if (PHOTO_NAME.test(name) && blob.size <= MAX_PHOTO_BYTES) {
        try {
            await sendFile(token, place, blob, name, { asPhoto: true, caption })
            return
        } catch (err) {
            if (!(err instanceof TelegramApiError) || err.status !== 400 || isUnreachableChat(err)) throw err
        }
    }
    await sendFile(token, place, blob, name, { asPhoto: false, caption })
}

export const TELEGRAM_TOOLS: TelegramTool[] = [
    {
        name: 'list_chats',
        description: 'The Telegram chats you were written in or added to, newest first: private chats, groups and their topics, channels you administer. Use their names with send_message and send_file.',
        inputSchema: { type: 'object', properties: {} },
        reads: true,
        run: async context =>
            ({
                chats: (await chatsOf(context)).map(row => ({
                    chat: row.title,
                    chat_id: row.chat_id,
                    kind: row.kind,
                    ...(row.topic_id ? { topic: row.topic_title ?? String(row.topic_id), topic_id: String(row.topic_id) } : {}),
                    last_message_at: row.last_message_at,
                    ...(row.left_at ? { removed: true } : {}),
                })),
            }),
    },
    {
        name: 'send_message',
        description: 'Send a message to a Telegram chat you are in, or to one topic of a group. Your answer to the conversation you are in is already sent for you: use this only to write somewhere else.',
        inputSchema: { type: 'object', properties: { chat, topic, text: { type: 'string', description: 'What to write, in Markdown' } }, required: ['chat', 'text'] },
        quota: { action: 'send' },
        run: async (context, params) => {
            const token = await botTokenOf(context)
            const place = await placeOf(context, params)
            try {
                let sent = 0
                for (const message of telegramMessages(String(params.text))) {
                    await sendMessage(token, place, message, { html: true })
                    sent++
                }
                return { sent: sent > 0, messages: sent }
            } catch (err) {
                refusalOf(err)
            }
        },
    },
    {
        name: 'send_file',
        scope: 'files',
        description: 'Send a file of your own folder to a Telegram chat you are in, or to one topic of a group. A picture shows in the chat.',
        inputSchema: {
            type: 'object',
            properties: {
                path: { type: 'string', description: 'The file’s path in your folder, e.g. reports/q4.pdf' },
                chat,
                topic,
                caption: { type: 'string', description: 'A short message sent with the file' },
            },
            required: ['path', 'chat'],
        },
        quota: { action: 'upload' },
        run: async (context, params) => {
            const token = await botTokenOf(context)
            const place = await placeOf(context, params)
            const path = String(params.path).replace(/^\/+/, '')
            const file = await fetchRawFile(await context.engine(), `/agents/${encodeURIComponent(context.engineAgentId)}/files`, path)
            if (!file.ok) throw new AppToolRefusal(`There is no file ${path} in your folder. Nothing was sent.`)
            const blob = await file.blob()
            if (blob.size > MAX_FILE_BYTES) throw new AppToolRefusal('That file is over 50 MB, more than a Telegram bot sends. Share a link to it instead. Nothing was sent.')
            const name = path.split('/').pop() || 'file'
            try {
                await sendAsSeen(token, place, blob, name, params.caption ? String(params.caption) : undefined)
                return { sent: true, file: name }
            } catch (err) {
                refusalOf(err)
            }
        },
    },
]
