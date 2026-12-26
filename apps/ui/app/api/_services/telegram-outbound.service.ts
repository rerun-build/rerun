import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { reportBestEffortFailure, SESSION_LINK_PARAM } from '@rerun/contracts'
import type { Database } from '@/app/api/database.types'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { stripBroadcasts } from '@/lib/apps/slack/mrkdwn'
import { telegramCardOf, type PendingQuestion } from '@/lib/apps/telegram/cards'
import { TelegramApiError, isUnreachableChat, sendMessage, setMessageReaction, type InlineKeyboard, type TelegramPlace } from '@/lib/apps/telegram/client'
import { TELEGRAM_APP_SLUG, openBotToken } from '@/lib/apps/telegram/connections'
import { parseConversationKey, type TelegramAddress } from '@/lib/apps/telegram/events'
import { telegramMessages } from '@/lib/apps/telegram/html'
import { brandAppUrl } from '@/lib/brand/urls'
import { workspaceBrand } from '@/lib/brand/workspace'
import { getRun } from '@/lib/engine/client'
import type { StoredNotification } from '@/lib/notifications/inbound'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>
type ChatUpdate = Database['public']['Tables']['app_connection_chats']['Update']

type TelegramRelay = { token: string; connectionId: string; address: TelegramAddress; wokenBy: number | null; conversationUrl: string; brandName: string; telegramRunId: string | null }

// The Telegram chat a conversation answers in, with what sending there takes. Null for a conversation
// that did not start in Telegram, or whose coworker no longer has that bot.
async function telegramRelayOf(supabase: Client, workspaceId: number, agentId: string, conversationId: string): Promise<TelegramRelay | null> {
    const { data: session } = await selectMaybeSingle(supabase, 'sessions', ['channel', 'channel_run_id'] as const, { id: conversationId, agent_id: agentId })
    const address = parseConversationKey(session?.channel)
    if (!address) return null
    const { data: bindings } = await selectMany(supabase, 'app_connection_agents', ['connection_id'] as const, { agent_id: agentId, app_slug: TELEGRAM_APP_SLUG })
    if (!bindings?.length) return null
    const { data: connections } = await selectMany(supabase, 'app_connections', ['id', 'provider_credentials'] as const, { id: bindings.map(binding => binding.connection_id), workspace_id: workspaceId, provider_account_id: address.botId, status: ['connected', 'paused'] }, undefined, 1)
    const connection = connections?.[0]
    const token = openBotToken(connection?.provider_credentials ?? null)
    if (!connection || !token) return null
    const { data: chat } = await selectMaybeSingle(supabase, 'app_connection_chats', ['woken_by_message_id'] as const, { connection_id: connection.id, chat_id: address.chatId, topic_id: address.topicId })
    const brand = await workspaceBrand(workspaceId)
    const conversationUrl = `${brandAppUrl(brand).replace(/\/$/, '')}/?${new URLSearchParams({ agent: agentId, [SESSION_LINK_PARAM]: conversationId })}`
    return { token, connectionId: connection.id, address, wokenBy: chat?.woken_by_message_id ?? null, conversationUrl, brandName: brand.name, telegramRunId: session?.channel_run_id ?? null }
}

const placeOf = (relay: TelegramRelay): TelegramPlace => ({ chatId: relay.address.chatId, topicId: relay.address.topicId })

const plainOf = (html: string) =>
    html
        .replace(/<[^>]+>/g, '')
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&quot;', '"')
        .replaceAll('&amp;', '&')

/**
 * Sends one message of the coworker in the chat, quoting the message that woke it. HTML Telegram
 * cannot parse goes again as plain text rather than not at all. A chat the bot was taken out of is
 * marked left, and the answer stays in the app.
 */
async function send(supabase: Client, relay: TelegramRelay, html: string, keyboard?: InlineKeyboard): Promise<number | null> {
    const options = { replyTo: relay.wokenBy ?? undefined, keyboard }
    try {
        return (await sendMessage(relay.token, placeOf(relay), html, { ...options, html: true })).message_id
    } catch (err) {
        if (err instanceof TelegramApiError && err.status === 400 && /parse entities/i.test(err.description)) return (await sendMessage(relay.token, placeOf(relay), plainOf(html), options)).message_id
        if (isUnreachableChat(err)) {
            const { error } = await supabase.from('app_connection_chats').update<ChatUpdate>({ left_at: new Date().toISOString() }).eq('connection_id', relay.connectionId).eq('chat_id', relay.address.chatId)
            if (error) reportBestEffortFailure(error, 'telegram chat not marked left')
            return null
        }
        throw err
    }
}

async function settleReaction(relay: TelegramRelay, done: boolean): Promise<void> {
    if (!relay.wokenBy) return
    await setMessageReaction(relay.token, relay.address.chatId, relay.wokenBy, done ? '👌' : null).catch(err => reportBestEffortFailure(err, 'telegram reaction not settled'))
}

async function sendAnswer(supabase: Client, relay: TelegramRelay, markdown: string): Promise<void> {
    for (const html of telegramMessages(stripBroadcasts(markdown))) await send(supabase, relay, html)
}

const appLink = (relay: TelegramRelay): InlineKeyboard | undefined => (relay.conversationUrl.startsWith('https://') ? [[{ text: `Open in ${relay.brandName.slice(0, 40)}`, url: relay.conversationUrl }]] : undefined)

/*
 * Sends what a run of a conversation started in Telegram has to say there: its whole answer once it
 * ends, cut into messages Telegram takes, or a line and a link to the conversation when it failed. The
 * 👀 on the message that woke the coworker becomes 👌, or goes.
 */
async function relayRunEnd(supabase: Client, relay: TelegramRelay, { workspaceId, agent, notification }: RelayInput): Promise<void> {
    if (!agent.engine_agent_id) return
    if (notification.kind === 'error') {
        await send(supabase, relay, `I could not finish this one. The conversation is in ${relay.brandName}.`, appLink(relay))
        await settleReaction(relay, false)
        return
    }
    if (notification.kind !== 'done' || !notification.runId) return
    const run = await getRun(await getWorkspaceConnection(workspaceId), agent.engine_agent_id, notification.runId)
    await sendAnswer(supabase, relay, run.output ?? '')
    await settleReaction(relay, true)
}

// A card the coworker raised: buttons for a question with one choice, a link to the app otherwise.
async function relayCard(supabase: Client, relay: TelegramRelay, { workspaceId, agent, conversationId, notification }: RelayInput): Promise<void> {
    const { toolCallId, toolName, input } = notification.metadata ?? {}
    if (typeof toolCallId !== 'string' || typeof toolName !== 'string') return
    const card = telegramCardOf({ toolName, toolCallId, input: input && typeof input === 'object' ? (input as Record<string, unknown>) : {}, summary: notification.message, conversationUrl: relay.conversationUrl, brandName: relay.brandName })
    if (!card) return
    // What the coworker wrote before it stopped to ask: the draft an approval is about.
    if (agent.engine_agent_id && notification.runId) {
        const run = await getRun(await getWorkspaceConnection(workspaceId), agent.engine_agent_id, notification.runId).catch(err => {
            reportBestEffortFailure(err, 'telegram draft before a card not read')
            return null
        })
        await sendAnswer(supabase, relay, run?.output ?? '')
    }
    const messageId = await send(supabase, relay, card.html, card.keyboard)
    if (!card.question || !messageId) return
    const pending: PendingQuestion & { messageId: number } = { messageId, conversationId, ...card.question }
    const { error } = await supabase.from('app_connection_chats').update<ChatUpdate>({ pending_question: pending }).eq('connection_id', relay.connectionId).eq('chat_id', relay.address.chatId).eq('topic_id', relay.address.topicId)
    if (error) reportBestEffortFailure(error, 'telegram question not kept')
}

type RelayInput = { workspaceId: number; agent: { id: string; engine_agent_id: string | null }; conversationId: string; notification: StoredNotification }

/**
 * What a conversation started in Telegram has to say there, from the engine webhook: the answer once
 * a run ends, a card when the coworker waits on someone.
 */
export async function relayToTelegram(supabase: Client, input: RelayInput): Promise<void> {
    const { event } = input.notification
    if (event !== 'agent.message.completed' && event !== 'agent.notification') return
    const relay = await telegramRelayOf(supabase, input.workspaceId, input.agent.id, input.conversationId)
    // A run someone started in the app, in a conversation born in Telegram, stays in the app.
    if (!relay || !input.notification.runId || input.notification.runId !== relay.telegramRunId) return
    if (event === 'agent.message.completed') await relayRunEnd(supabase, relay, input)
    else await relayCard(supabase, relay, input)
}
