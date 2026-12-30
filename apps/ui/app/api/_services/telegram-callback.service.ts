import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { reportBestEffortFailure, type MessageAuthor } from '@rerun/contracts'
import type { Database } from '@/app/api/database.types'
import { memberActor } from '@/app/api/_auth/access'
import { callableFromChannel } from '@/app/api/_services/channel-turn.service'
import { replyAs } from '@/app/api/_services/reply.service'
import { wakeIfAsleep, WORKSPACE_WAKING } from '@/app/api/_services/workspace-sleep.service'
import { ApiError } from '@/lib/api-error'
import { answerIndexOf, type PendingQuestion } from '@/lib/apps/telegram/cards'
import { answerCallbackQuery, editMessageReplyMarkup } from '@/lib/apps/telegram/client'
import { openBotToken } from '@/lib/apps/telegram/connections'
import { conversationPrefix, placeOf, senderName, type TelegramCallbackQuery } from '@/lib/apps/telegram/events'
import { workspaceBrand } from '@/lib/brand/workspace'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>
type SessionUpdate = Database['public']['Tables']['sessions']['Update']
type ChatUpdate = Database['public']['Tables']['app_connection_chats']['Update']

type CallbackConnection = { id: string; workspace_id: number; provider_account_id: string | null; provider_credentials: string | null; connected_by: string | null }

function pendingOf(value: unknown): (PendingQuestion & { messageId: number }) | null {
    const raw = value as Partial<PendingQuestion & { messageId: number }> | null
    return raw && typeof raw.messageId === 'number' && typeof raw.conversationId === 'string' && typeof raw.toolCallId === 'string' && Array.isArray(raw.options) ? (raw as PendingQuestion & { messageId: number }) : null
}

/**
 * Answers the question a button names, as anyone in the chat could in words. Telegram vouches for
 * nobody: the member who gave the coworker its bot only finds the conversation, and the run keeps the
 * rights of the coworker's Box, as a typed message does. The buttons go once answered; a question
 * already answered (in the app, or by a quicker click) says so.
 */
export async function handleTelegramCallback(supabase: Client, connection: CallbackConnection, query: TelegramCallbackQuery): Promise<void> {
    const token = openBotToken(connection.provider_credentials)
    const index = answerIndexOf(query.data)
    const message = query.message
    if (!token) return
    const toast = (text?: string) => answerCallbackQuery(token, query.id, text).catch(err => reportBestEffortFailure(err, 'telegram callback not answered'))
    if (index === null || !message || !connection.provider_account_id) {
        await toast()
        return
    }

    const place = placeOf(message)
    const clearButtons = () => editMessageReplyMarkup(token, place.chatId, message.message_id).catch(err => reportBestEffortFailure(err, 'telegram buttons not removed'))
    const { data: chat } = await selectMaybeSingle(supabase, 'app_connection_chats', ['pending_question'] as const, { connection_id: connection.id, chat_id: place.chatId, topic_id: place.topicId })
    const pending = pendingOf(chat?.pending_question)
    const option = pending?.messageId === message.message_id ? pending.options[index] : undefined
    if (!pending || option === undefined) {
        await clearButtons()
        await toast('This question was already answered.')
        return
    }

    const { data: binding } = await selectMaybeSingle(supabase, 'app_connection_agents', ['agent_id'] as const, { connection_id: connection.id })
    const [{ data: session }, { data: agent }] = binding
        ? await Promise.all([selectMaybeSingle(supabase, 'sessions', ['id', 'channel'] as const, { id: pending.conversationId, agent_id: binding.agent_id }), selectMaybeSingle(supabase, 'agents', ['space_id'] as const, { id: binding.agent_id })])
        : [{ data: null }, { data: null }]
    if (!agent || !session?.channel?.startsWith(conversationPrefix(connection.provider_account_id, place))) {
        await toast()
        return
    }
    const brandName = (await workspaceBrand(connection.workspace_id)).name
    const actor = connection.connected_by ? await memberActor(connection.workspace_id, connection.connected_by) : null
    if (!actor) {
        await toast(`This question can only be answered in ${brandName} now.`)
        return
    }

    const author: MessageAuthor = { id: actor.userId, name: `${senderName(query.from)} (Telegram)`.slice(0, 80) }
    if (await wakeIfAsleep(connection.workspace_id)) {
        await toast(WORKSPACE_WAKING)
        return
    }
    try {
        const boxRun = { person: { callableAgentIds: await callableFromChannel(supabase, connection.workspace_id, agent.space_id) }, privateSetup: true }
        const { runId } = await replyAs(actor, author, session.id, { action: 'reply', toolCallId: pending.toolCallId, text: option }, boxRun)
        await supabase.from('sessions').update<SessionUpdate>({ channel_run_id: runId }).eq('id', session.id)
    } catch (err) {
        if (err instanceof ApiError && err.code === 'conversationArchived') {
            await toast(`This conversation was archived in ${brandName}. Restore it there to answer.`)
            return
        }
        if (err instanceof ApiError && err.status === 409) {
            await clearButtons()
            await toast('This question was already answered.')
            return
        }
        await toast(`Your answer did not reach the coworker. Try again, or answer in ${brandName}.`)
        throw err
    }
    // The answer that follows quotes the question it answers.
    const { error } = await supabase.from('app_connection_chats').update<ChatUpdate>({ pending_question: null, woken_by_message_id: message.message_id }).eq('connection_id', connection.id).eq('chat_id', place.chatId).eq('topic_id', place.topicId)
    if (error) reportBestEffortFailure(error, 'telegram question not cleared')
    await clearButtons()
    await toast(option)
}
