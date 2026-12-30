import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { agentKindPolicy, reportBestEffortFailure } from '@rerun/contracts'
import type { Database } from '@/app/api/database.types'
import { recentConversation, startChannelTurn, type ChannelTurnOutcome } from '@/app/api/_services/channel-turn.service'
import { holdWhileAsleep } from '@/app/api/_services/held-signals.service'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { channelAnswers, conversationTitle } from '@/lib/apps/channel-conversation'
import { claimQuota, connectionScope } from '@/lib/apps/connections'
import { DAILY_WAKE_LIMIT, dayKey } from '@/lib/apps/quotas'
import { gatherAlbum } from '@/lib/apps/telegram/albums'
import { readTelegramAttachment } from '@/lib/apps/telegram/attachments'
import { sendChatAction, sendMessage, setMessageReaction } from '@/lib/apps/telegram/client'
import { TELEGRAM_APP_SLUG, openBotToken } from '@/lib/apps/telegram/connections'
import {
    chatKindOf,
    chatTitleOf,
    conversationKey,
    conversationPrefix,
    frameTelegramMessage,
    placeOf,
    readableTelegramText,
    wakeDecision,
    type TelegramChatMemberUpdate,
    type TelegramMessage,
    type TelegramSelf,
    type TelegramUpdate,
    type TelegramUser,
    type TelegramWakeReason,
} from '@/lib/apps/telegram/events'
import { workspaceBrand } from '@/lib/brand/workspace'
import { workspaceAiRegion } from '@/lib/workspace/ai-data.server'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { handleTelegramCallback } from './telegram-callback.service'

type Client = SupabaseClient<Database>
type ChatInsert = Database['public']['Tables']['app_connection_chats']['Insert']
type ChatUpdate = Database['public']['Tables']['app_connection_chats']['Update']

export type TelegramConnection = {
    id: string
    workspace_id: number
    label: string | null
    status: string
    pause_reason: string | null
    provider_account_id: string | null
    provider_member_id: string | null
    provider_credentials: string | null
    connected_by: string | null
}

function selfOf(connection: Pick<TelegramConnection, 'provider_account_id' | 'provider_member_id'>): TelegramSelf | null {
    return connection.provider_account_id && connection.provider_member_id ? { botId: connection.provider_account_id, username: connection.provider_member_id } : null
}

// --- The chats the bot is in ---

// Every chat and topic the bot hears from is kept, with its name, for list_chats and the dialog.
async function keepChat(supabase: Client, connectionId: string, message: TelegramMessage, now: Date): Promise<void> {
    const place = placeOf(message)
    const topicTitle = message.reply_to_message?.forum_topic_created?.name ?? message.forum_topic_created?.name
    const row: ChatInsert = {
        connection_id: connectionId,
        chat_id: place.chatId,
        topic_id: place.topicId,
        kind: chatKindOf(message),
        title: chatTitleOf(message.chat),
        ...(topicTitle ? { topic_title: topicTitle.slice(0, 200) } : {}),
        left_at: null,
        last_message_at: new Date(message.date * 1000 || now.getTime()).toISOString(),
    }
    const { error } = await supabase.from('app_connection_chats').upsert<ChatInsert>(row, { onConflict: 'connection_id,chat_id,topic_id' })
    if (error) reportBestEffortFailure(error, 'telegram chat not kept')
}

// The bot added to a group, or taken out of it (or blocked in a private chat).
async function keepMembership(supabase: Client, connectionId: string, update: TelegramChatMemberUpdate): Promise<void> {
    const chatId = String(update.chat.id)
    if (update.new_chat_member.status === 'left' || update.new_chat_member.status === 'kicked') {
        const { error } = await supabase.from('app_connection_chats').update<ChatUpdate>({ left_at: new Date(update.date * 1000).toISOString() }).eq('connection_id', connectionId).eq('chat_id', chatId)
        if (error) reportBestEffortFailure(error, 'telegram chat not marked left')
        return
    }
    const row: ChatInsert = { connection_id: connectionId, chat_id: chatId, topic_id: 0, kind: update.chat.type === 'private' ? 'private' : 'group', title: chatTitleOf(update.chat), left_at: null }
    const { error } = await supabase.from('app_connection_chats').upsert<ChatInsert>(row, { onConflict: 'connection_id,chat_id,topic_id' })
    if (error) reportBestEffortFailure(error, 'telegram chat not kept')
}

// The item of an album (or the lone message) that wakes the coworker, with why.
function wakingItemOf(items: TelegramMessage[], self: TelegramSelf, events: string[]): { message: TelegramMessage; from: TelegramUser; reason: TelegramWakeReason } | null {
    for (const message of items) {
        const decision = wakeDecision(message, self, events)
        if (decision.wake && message.from) return { message, from: message.from, reason: decision.reason }
    }
    return null
}

/**
 * Acts on one verified, deduplicated update of a coworker's bot: a message meant for it starts or
 * continues its conversation in that chat and topic, with 👀 on the message and the bot typing. Its
 * answer is sent by the engine webhook once the run ends. `album`: the update waited for a workspace
 * asleep, its photos already gathered.
 */
export async function handleTelegramUpdate(supabase: Client, connection: TelegramConnection, update: TelegramUpdate, { now = new Date(), album }: { now?: Date; album?: TelegramMessage[] } = {}): Promise<void> {
    if (update.my_chat_member) return keepMembership(supabase, connection.id, update.my_chat_member)
    if (update.callback_query) return handleTelegramCallback(supabase, connection, update.callback_query)
    const incoming = update.message
    const token = openBotToken(connection.provider_credentials)
    const self = selfOf(connection)
    if (!incoming || !token || !self) return
    await keepChat(supabase, connection.id, incoming, now)

    // An album is one turn: its photos without a caption follow the one that mentions the bot.
    const items = album ?? (incoming.media_group_id ? await gatherAlbum(`${connection.id}:${incoming.media_group_id}`, incoming) : [incoming])
    if (!items) return
    const { data: binding } = await selectMaybeSingle(supabase, 'app_connection_agents', ['agent_id', 'wake_on_events', 'allowed_chats'] as const, { connection_id: connection.id })
    const woken = binding && wakingItemOf(items, self, binding.wake_on_events)
    if (!woken) return
    const { message, from, reason } = woken
    if (reason !== 'private' && binding.allowed_chats && !binding.allowed_chats.includes(String(message.chat.id))) return

    const { data: agent } = await selectMaybeSingle(supabase, 'agents', ['id', 'name', 'kind', 'space_id', 'engine_agent_id', 'disabled_at'] as const, { id: binding.agent_id })
    if (!agent?.engine_agent_id || agentKindPolicy(agent.kind).conversations === 'per-member') return
    const engineAgentId = agent.engine_agent_id
    const { data: app } = await selectMaybeSingle(supabase, 'workspace_apps', ['status'] as const, { workspace_id: connection.workspace_id, app_slug: TELEGRAM_APP_SLUG })

    const place = placeOf(message)
    const answers = channelAnswers({ provider: 'Telegram', brandName: (await workspaceBrand(connection.workspace_id)).name })
    const say = (text: string) => sendMessage(token, place, text, { replyTo: message.message_id }).catch(err => reportBestEffortFailure(err, 'telegram reply not sent'))

    if (connection.status === 'paused' || app?.status !== 'active') {
        await say(answers.paused(connection.pause_reason))
        return
    }
    if (connection.status !== 'connected') return
    if (agent.disabled_at) {
        await say(answers.switchedOff)
        return
    }
    const seen = () => setMessageReaction(token, place.chatId, message.message_id, '👀').catch(err => reportBestEffortFailure(err, 'telegram reaction not set'))
    if (await holdWhileAsleep(connection.workspace_id, { kind: 'telegram', connectionId: connection.id, update, album: items })) {
        await seen()
        return
    }
    const conversation = await recentConversation(supabase, agent.id, conversationPrefix(self.botId, place), conversationKey(self.botId, place, message.message_id), now)
    if (!(await claimQuota(supabase, connectionScope(connection.id), 'wake', [dayKey(now)], [DAILY_WAKE_LIMIT]))) {
        await say(answers.limitReached)
        return
    }

    await seen()
    await sendChatAction(token, place, 'typing').catch(err => reportBestEffortFailure(err, 'telegram typing not shown'))

    const region = await workspaceAiRegion(connection.workspace_id)
    const target = { engineAgentId, engine: () => getWorkspaceConnection(connection.workspace_id) }
    const attachments = (await Promise.all(items.map(item => readTelegramAttachment({ token, message: item, target, region })))).flat()
    const text = items
        .map(item => readableTelegramText(item, self, agent.name))
        .filter(Boolean)
        .join('\n')
    const framed = frameTelegramMessage({
        text,
        from,
        reason,
        chatTitle: message.chat.type === 'private' ? null : chatTitleOf(message.chat),
        topicTitle: message.reply_to_message?.forum_topic_created?.name ?? null,
        at: new Date(message.date * 1000),
        attachments,
    })

    let outcome: ChannelTurnOutcome
    try {
        // Telegram vouches for nobody: the person never acts as a member of the workspace.
        outcome = await startChannelTurn(supabase, { app: TELEGRAM_APP_SLUG, connectionId: connection.id, workspaceId: connection.workspace_id, agent: { ...agent, engine_agent_id: engineAgentId }, conversation, message: framed, title: conversationTitle(text, 'Telegram'), reason, now })
    } catch (err) {
        // Telegram does not send an update again once it was answered: the person hears it failed.
        console.error('[apps:telegram] could not start the coworker', err)
        await setMessageReaction(token, place.chatId, message.message_id, null).catch(err => reportBestEffortFailure(err, 'telegram reaction not cleared'))
        await say(answers.notStarted)
        return
    }
    if (outcome.kind === 'started') {
        const { error } = await supabase.from('app_connection_chats').update<ChatUpdate>({ woken_by_message_id: message.message_id }).eq('connection_id', connection.id).eq('chat_id', place.chatId).eq('topic_id', place.topicId)
        if (error) reportBestEffortFailure(error, 'telegram woken message not kept')
        return
    }
    // Nothing runs on this message: its 👀 goes with the answer that says why.
    await setMessageReaction(token, place.chatId, message.message_id, null).catch(err => reportBestEffortFailure(err, 'telegram reaction not cleared'))
    if (outcome.kind === 'archived') await say(answers.archived)
    if (outcome.kind === 'awaited') await say(outcome.refusal)
    if (outcome.kind === 'busy') await say(answers.busy)
}
