import type { SupabaseClient } from '@supabase/supabase-js'
import { triggerTask } from '@rerun/cloud/tasks'
import type { BuddyLook } from '@rerun/ui/iso-grid'
import type { Database } from '@/app/api/database.types'
import { updateConnection } from '@/lib/apps/connections'
import { appUrl } from '@/lib/app-url'
import { brandTerms } from '@/lib/brand/links'
import { workspaceBrand } from '@/lib/brand/workspace'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import type { teamsRefreshTask } from '@/trigger/teams-pro-refresh'
import { putBot } from './bots'
import { openBotSecrets, sealBotSecrets } from './connections'
import { COLOR_ICON, OUTLINE_ICON } from './icons'
import { coworkerPackage, teamsPaths, type CoworkerTeamsApp } from './manifest'
import { updateApp } from './org-catalog'
import { orgCatalogToken, TEAMS_APP_SLUG } from './org-token'

type Client = SupabaseClient<Database>

type Published = { connectionId: string; workspaceId: number; botAppId: string; version: number }

export async function teamsAppOf({ workspaceId, ...published }: Published, coworker: { name: string; description: string | null }): Promise<CoworkerTeamsApp> {
    const brand = await workspaceBrand(workspaceId)
    return { ...published, name: coworker.name, role: coworker.description, brandName: brand.name, links: brandTerms(brand), hubUrl: appUrl() }
}

export type TeamsRefreshPayload = { connectionId: string }

type DrawIcon = (agentId: string, look: BuddyLook | undefined) => Promise<Uint8Array>

/**
 * Publishes the coworker again as it now is in Rerun: its name, its role and its face. Runs in a background
 * task, the only place that draws the face; a self-hosted install, whose tasks run in the app, keeps the
 * default one.
 */
export async function republishCoworker(supabase: Client, { connectionId }: TeamsRefreshPayload, drawIcon: DrawIcon = async () => COLOR_ICON): Promise<boolean> {
    const { data: connection, error } = await selectMaybeSingle(supabase, 'app_connections', ['workspace_id', 'status', 'provider_account_id', 'provider_credentials'] as const, { id: connectionId, app_slug: TEAMS_APP_SLUG })
    if (error) throw new Error(`Failed to read the Teams connection ${connectionId}: ${error.message}`)
    const secrets = openBotSecrets(connection?.provider_credentials ?? null)
    if (!connection?.provider_account_id || connection.status === 'deleted' || !secrets?.catalogAppId) return false
    const { data: binding, error: bindingError } = await selectMaybeSingle(supabase, 'app_connection_agents', ['agent_id'] as const, { connection_id: connectionId })
    if (bindingError) throw new Error(`Failed to read who holds the Teams connection ${connectionId}: ${bindingError.message}`)
    if (!binding) return false
    const { data: agent, error: agentError } = await selectMaybeSingle(supabase, 'agents', ['id', 'name', 'description', 'look'] as const, { id: binding.agent_id })
    if (agentError) throw new Error(`Failed to read the coworker ${binding.agent_id}: ${agentError.message}`)
    if (!agent) return false

    const version = secrets.version + 1
    const app = await teamsAppOf({ connectionId, workspaceId: connection.workspace_id, botAppId: connection.provider_account_id, version }, agent)
    const color = await drawIcon(agent.id, (agent.look ?? undefined) as BuddyLook | undefined)
    const { token } = await orgCatalogToken(supabase, connection.workspace_id)
    await putBot({ botName: secrets.botName, appId: app.botAppId, displayName: agent.name, endpoint: teamsPaths(app.hubUrl, connectionId).messages })
    await updateApp(token, secrets.catalogAppId, coworkerPackage(app, { color, outline: OUTLINE_ICON }))
    await updateConnection(supabase, connectionId, { label: agent.name, provider_credentials: sealBotSecrets({ ...secrets, version }) })
    return true
}

export async function refreshTeamsRun(payload: TeamsRefreshPayload) {
    return { published: await republishCoworker(createServiceRoleClient(), payload) }
}

// Asked by id and a type only: importing the task itself would pull react-dom/server and sharp into the
// Next bundle. A coworker still under its old name or without its face works all the same.
export async function requestTeamsRefresh(connectionId: string): Promise<void> {
    try {
        await triggerTask<typeof teamsRefreshTask>('teams-pro-refresh', { connectionId })
    } catch (err) {
        console.error('[apps:teams] could not schedule the refresh of a coworker', err)
    }
}

/** Brings the coworker's Teams app in line with the coworker after its name, role or face changed in Rerun. */
export async function followCoworkerInTeams(supabase: Client, agentId: string): Promise<void> {
    const { data: bindings, error } = await selectMany(supabase, 'app_connection_agents', ['connection_id'] as const, { agent_id: agentId, app_slug: TEAMS_APP_SLUG })
    if (error) console.error('[apps:teams] a coworker keeps its old name or face in Teams for now', error.message)
    for (const binding of bindings ?? []) await requestTeamsRefresh(binding.connection_id)
}
