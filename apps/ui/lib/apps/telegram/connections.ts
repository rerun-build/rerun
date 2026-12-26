import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { hubPublicUrl } from '@/lib/apps/slack/manifest'
import { openSecret, sealSecret } from '@/lib/auth/two-step/seal'
import { workspaceStableUrl } from '@/lib/brand/workspace'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'
import { deleteWebhook, getWebhookInfo, isDeadToken } from './client'

type Client = SupabaseClient<Database>
type ConnectionUpdate = Database['public']['Tables']['app_connections']['Update']

export const TELEGRAM_APP_SLUG = 'telegram'

// The bot token BotFather gave, sealed in app_connections.provider_credentials. Its @username, without
// the @, is provider_member_id: a mention in a group names it. The secret Telegram
// sends back with every update is provider_webhook_secret. A row marked deleted that still holds the
// token still has its webhook at Telegram: the daily task takes it off and clears the token.
export function sealBotToken(token: string): string {
    return sealSecret(token)
}

export function openBotToken(sealed: string | null): string | null {
    return sealed ? openSecret(sealed) : null
}

// Where Telegram posts the bot's updates. For an agency's client, the agency's default address, the one
// whose domain never comes and goes.
export async function telegramWebhookUrl(workspaceId: number, connectionId: string): Promise<string> {
    const base = (await workspaceStableUrl(workspaceId)) ?? hubPublicUrl()
    return `${base.replace(/\/$/, '')}/api/webhooks/telegram/${connectionId}`
}

type BotRow = { id: string; provider_credentials: string | null }

/**
 * Takes the coworker's bot off Rerun: its webhook deleted, so Telegram stops sending its updates, and
 * its token forgotten. The bot itself stays the person's, in @BotFather. A token revoked there has no
 * webhook left to delete, and a bot given again since (to this coworker or another) keeps the webhook
 * of its new row. Throws when Telegram could not be reached, for the daily task to try again.
 */
export async function removeTelegramBot(supabase: Client, row: BotRow): Promise<void> {
    const token = openBotToken(row.provider_credentials)
    if (token) {
        const deleteOwnWebhook = async () => {
            const { url } = await getWebhookInfo(token)
            if (url.endsWith(`/api/webhooks/telegram/${row.id}`)) await deleteWebhook(token)
        }
        await deleteOwnWebhook().catch(err => {
            if (!isDeadToken(err)) throw err
        })
    }
    const { error } = await supabase.from('app_connections').update<ConnectionUpdate>({ provider_credentials: null, updated_at: new Date().toISOString() }).eq('id', row.id)
    if (error) throw new Error(error.message)
}

// The registry's entry point, shared with the other apps: the id is the bot's.
export async function deleteTelegramBot(botId: string): Promise<void> {
    const supabase = createServiceRoleClient()
    const { data } = await selectMany(supabase, 'app_connections', ['id', 'provider_credentials'] as const, { app_slug: TELEGRAM_APP_SLUG, provider_account_id: botId }, { column: 'created_at', ascending: false }, 1)
    const row = data?.[0]
    if (row) await removeTelegramBot(supabase, row)
}

// The chats each bot is still in, a group's topics counted once.
export async function openChatCounts(supabase: Client, connectionIds: string[]): Promise<Map<string, number>> {
    if (!connectionIds.length) return new Map()
    const { data: chats } = await selectMany(supabase, 'app_connection_chats', ['connection_id', 'chat_id'] as const, { connection_id: connectionIds, left_at: { isNull: true } })
    const counts = new Map<string, Set<string>>()
    for (const chat of chats ?? []) counts.set(chat.connection_id, (counts.get(chat.connection_id) ?? new Set()).add(chat.chat_id))
    return new Map([...counts].map(([id, ids]) => [id, ids.size]))
}
