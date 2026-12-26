import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { markNeedsReconnect } from '../connections'
import { TelegramApiError, isDeadToken } from './client'

type FailedCall = { toolName: string; connection: { id: string; workspace_id: number; label: string | null } }

// What the coworker reads when a Telegram call fails for a reason its tool did not explain (a chat it
// left, a rate limit are, in tools.ts): a token
// revoked in @BotFather signs the coworker out of Telegram until someone pastes a new one.
export async function telegramToolFailure(supabase: SupabaseClient<Database>, err: unknown, { toolName, connection }: FailedCall): Promise<string> {
    if (isDeadToken(err)) {
        await markNeedsReconnect(supabase, connection, 'telegram', 'token_revoked')
        return 'Your Telegram bot token was revoked. The admins have been asked for a new one. Nothing was sent.'
    }
    console.error(`[apps:telegram] ${toolName} failed`, err instanceof TelegramApiError ? `${err.status} ${err.description}` : err)
    return 'Telegram is unavailable right now. Nothing was sent. Try again in a few minutes.'
}
