import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { selectMany } from '@/supabase/supabase-helpers'
import { removeSlackApp } from './slack/connections'
import { removeTeamsBot } from './teams/connections'
import { removeTelegramBot } from './telegram/connections'
import { COWORKER_APP_SLUGS, type CoworkerAppSlug } from './types'

type Client = SupabaseClient<Database>
type ConnectionUpdate = Database['public']['Tables']['app_connections']['Update']

type OwnedRow = { id: string; workspace_id: number; provider_account_id: string | null; provider_credentials: string | null }

// What takes a coworker's own app off its provider: the Slack app deleted, the Teams bot and its
// catalogue entry, the Telegram bot's webhook.
const REMOVE_AT_PROVIDER: Record<CoworkerAppSlug, (supabase: Client, row: OwnedRow) => Promise<void>> = {
    slack: removeSlackApp,
    teams: removeTeamsBot,
    telegram: removeTelegramBot,
}

function removeAtProvider(slug: CoworkerAppSlug, supabase: Client, row: OwnedRow): Promise<void> {
    return REMOVE_AT_PROVIDER[slug](supabase, row)
}

/**
 * A coworker deleted from the workspace, or whose app's service is uninstalled, leaves Slack,
 * Teams and Telegram with it. Its binding goes with the agent row, so this runs before, while the connection can
 * still be found from the coworker. What the provider does not take now, the app's daily task does.
 */
export async function removeCoworkerApps(supabase: Client, workspaceId: number, agentId: string, slugs: readonly CoworkerAppSlug[] = COWORKER_APP_SLUGS): Promise<void> {
    for (const slug of slugs) {
        const { data: bindings } = await selectMany(supabase, 'app_connection_agents', ['connection_id'] as const, { agent_id: agentId, app_slug: slug })
        if (!bindings?.length) continue
        const { data: rows } = await selectMany(supabase, 'app_connections', ['id', 'workspace_id', 'provider_account_id', 'provider_credentials'] as const, { id: bindings.map(binding => binding.connection_id), workspace_id: workspaceId, status: { neq: 'deleted' } })
        for (const row of rows ?? []) {
            const { error } = await supabase.from('app_connections').update<ConnectionUpdate>({ status: 'deleted', pause_reason: null, paused_until: null, updated_at: new Date().toISOString() }).eq('id', row.id)
            if (error) throw new Error(error.message)
            await removeAtProvider(slug, supabase, row).catch(err => console.warn(`[apps:${slug}] left at the provider until the daily task`, err instanceof Error ? err.message : err))
        }
    }
}
