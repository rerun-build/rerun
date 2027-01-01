import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { openSecret, sealSecret } from '@/lib/auth/two-step/seal'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'
import { deleteBot, deleteEntraApp, type Removal } from './bots'
import { unpublishApp } from './org-catalog'
import { orgCatalogToken, TEAMS_APP_SLUG } from './org-token'
import type { BotCredentials } from './tokens'

type Client = SupabaseClient<Database>
type ConnectionUpdate = Database['public']['Tables']['app_connections']['Update']

// What a coworker holds at Microsoft, sealed in app_connections.provider_credentials as each piece is made:
// its Entra app, its Azure bot, its entry in the organization's catalogue. The bot's app id is
// provider_account_id. A row marked deleted that still holds them still has something there: the daily
// task takes it off and clears them.
export type TeamsBotSecrets = {
    tenantId: string
    objectId: string
    botName: string
    clientSecret?: string
    secretExpiresAt?: string
    catalogAppId?: string
    // The packages published for it so far.
    version: number
}

export function sealBotSecrets(secrets: TeamsBotSecrets): string {
    return sealSecret(JSON.stringify(secrets))
}

export function openBotSecrets(sealed: string | null): TeamsBotSecrets | null {
    return sealed ? (JSON.parse(openSecret(sealed)) as TeamsBotSecrets) : null
}

export function botCredentialsOf(row: { provider_account_id: string | null; provider_credentials: string | null }): BotCredentials | null {
    const clientSecret = openBotSecrets(row.provider_credentials)?.clientSecret
    return clientSecret && row.provider_account_id ? { appId: row.provider_account_id, clientSecret } : null
}

type BotRow = { id: string; workspace_id: number; provider_credentials: string | null }

/**
 * Takes a coworker out of Teams: its bot and its Entra app first, which are Rerun's and stop it at once, then
 * its entry in the organization's catalogue. That last one needs the admin's sign-in: without it this throws,
 * and the daily task tries again once someone signed in. An entry in an organization the workspace has since
 * left is out of reach for good. An addition that just failed says `justCreated`: an Entra app that cannot be
 * seen yet throws too, and is left to the daily task.
 */
export async function removeTeamsBot(supabase: Client, row: BotRow, removal: Removal = {}): Promise<void> {
    const secrets = openBotSecrets(row.provider_credentials)
    if (!secrets) return
    await deleteBot(secrets.botName)
    await deleteEntraApp(secrets.objectId, removal)
    if (secrets.catalogAppId) {
        const { token, tenantId } = await orgCatalogToken(supabase, row.workspace_id)
        if (tenantId === secrets.tenantId) await unpublishApp(token, secrets.catalogAppId)
    }
    const { error } = await supabase.from('app_connections').update<ConnectionUpdate>({ provider_credentials: null, updated_at: new Date().toISOString() }).eq('id', row.id)
    if (error) throw new Error(error.message)
}

// The registry's entry point, shared with the other apps: the id is the bot's.
export async function deleteTeamsBot(botAppId: string): Promise<void> {
    const supabase = createServiceRoleClient()
    const { data, error } = await selectMany(supabase, 'app_connections', ['id', 'workspace_id', 'provider_credentials'] as const, { app_slug: TEAMS_APP_SLUG, provider_account_id: botAppId }, { column: 'created_at', ascending: false }, 1)
    if (error) throw new Error(`Failed to read the Teams bot ${botAppId}: ${error.message}`)
    const row = data?.[0]
    if (row) await removeTeamsBot(supabase, row)
}
