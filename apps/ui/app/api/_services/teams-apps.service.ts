import 'server-only'
import { ADDON_EVENTS, agentKindPolicy, mapWithConcurrency, PAID_APP_SERVICE_SLUGS, type TeamsSetup } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import { can, memberActor } from '@/app/api/_auth/access'
import { AuthorizationError, requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import type { Database } from '@/app/api/database.types'
import { AppActionError, assertCanConnect, ensureWorkspaceApp, openConnection } from '@/app/api/_services/apps.service'
import { readCoworkerAppAccess } from '@/app/api/_services/coworker-app-access.service'
import { markWorkToolConnected } from '@/app/api/_services/getting-started.service'
import { appUrl } from '@/lib/app-url'
import { reportWorkspaceEvent } from '@/lib/apps/analytics'
import { syncAppConnector, unbindConnection } from '@/lib/apps/bindings'
import { claimQuota, updateConnection, workspaceScope } from '@/lib/apps/connections'
import { dayKey } from '@/lib/apps/quotas'
import { botNameOf, createBotSecret, createEntraApp, createServicePrincipal, openTeamsChannel, putBot, type Removal } from '@/lib/apps/teams/bots'
import { MicrosoftError } from '@/lib/apps/teams/client'
import { removeTeamsBot, sealBotSecrets, type TeamsBotSecrets } from '@/lib/apps/teams/connections'
import { COLOR_ICON, OUTLINE_ICON } from '@/lib/apps/teams/icons'
import { coworkerPackage, teamsPaths, teamsRedirectUri } from '@/lib/apps/teams/manifest'
import { openAdminInvite, openSignInState, sealAdminInvite, sealSignInState, type TeamsInvite, type TeamsSignInState } from '@/lib/apps/teams/oauth-state'
import { publishApp } from '@/lib/apps/teams/org-catalog'
import { exchangeSignInCode, microsoftAuthorizeUrl, orgCatalogToken, TEAMS_APP_SLUG, TeamsSignInMissing } from '@/lib/apps/teams/org-token'
import { requestTeamsRefresh, teamsAppOf } from '@/lib/apps/teams/refresh'
import { teamsConnectUrl, teamsSignInUrl, type TeamsSignInFailure } from '@/lib/apps/teams/setup'
import { DAILY_COWORKERS_ADDED_LIMIT } from '@/lib/apps/teams/quotas'
import { workspaceBrand } from '@/lib/brand/workspace'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectCount, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { installService } from './services.service'

type Client = SupabaseClient<Database>
type WorkspaceAppUpdate = Database['public']['Tables']['workspace_apps']['Update']
type ConnectionUpdate = Database['public']['Tables']['app_connections']['Update']
type BindingInsert = Database['public']['Tables']['app_connection_agents']['Insert']

const SLUG = TEAMS_APP_SLUG
const LEAVING_AT_ONCE = 4

// --- The organization's Microsoft 365 ---

export async function getTeamsSetup(): Promise<TeamsSetup> {
    const { workspace, userId, supabase } = await requireWorkspaceContext()
    const { data, error } = await selectMaybeSingle(supabase, 'workspace_apps', ['provider_team_id', 'provider_team_name', 'provider_credentials'] as const, { workspace_id: workspace.id, app_slug: SLUG })
    if (error) throw new Error(`Failed to read the Microsoft sign-in of workspace ${workspace.id}: ${error.message}`)
    const invite = sealAdminInvite({ workspaceId: workspace.id, userId })
    return {
        status: data?.provider_credentials ? 'connected' : data?.provider_team_id ? 'expired' : 'new',
        organization: data?.provider_team_name ?? null,
        adminLink: teamsConnectUrl(appUrl(), invite),
        signInUrl: teamsSignInUrl(appUrl(), invite),
    }
}

type TeamsInviteView = { workspaceName: string; brandName: string }

// The person who asked may have left since, or lost the right to connect an app, and the workspace may have
// been paused: their link then opens nothing.
async function mayStillConnect({ workspaceId, userId }: TeamsInvite): Promise<boolean> {
    const actor = await memberActor(workspaceId, userId)
    if (!actor || !can(actor, 'apps.paid')) return false
    const access = await readCoworkerAppAccess(createServiceRoleClient(), workspaceId, SLUG)
    return access.entitled && !access.boxesArchived && access.app?.status !== 'frozen'
}

/** What the page the admin opens says: which workspace asks. Null for a link that no longer opens anything. */
export async function readTeamsInvite(sealed: string | null): Promise<TeamsInviteView | null> {
    const invite = openAdminInvite(sealed)
    if (!invite || !(await mayStillConnect(invite))) return null
    const [{ data: workspace }, brand] = await Promise.all([selectMaybeSingle(createServiceRoleClient(), 'workspaces', ['name'] as const, { id: invite.workspaceId }), workspaceBrand(invite.workspaceId)])
    return workspace && { workspaceName: workspace.name ?? brand.name, brandName: brand.name }
}

/** Microsoft's sign-in page for an invite, or null when the invite no longer holds. */
export async function startTeamsSignIn(sealed: string | null, nonce: string): Promise<{ invite: TeamsInvite; authorizeUrl: string } | null> {
    const invite = openAdminInvite(sealed)
    if (!invite || !(await mayStillConnect(invite))) return null
    return { invite, authorizeUrl: microsoftAuthorizeUrl(sealSignInState({ ...invite, nonce }), teamsRedirectUri(appUrl())) }
}

type SignInAnswer = { state: string | null; nonce: string | null; code: string | null; error: string | null }
export type TeamsSignInOutcome = { status: 'connected' } | { status: 'refused'; code: TeamsSignInFailure }

const refusedSignIn = (code: TeamsSignInFailure): TeamsSignInOutcome => ({ status: 'refused', code })

/**
 * Microsoft's answer once the Teams admin signed in. The sealed state is the authority, held by the browser
 * that left for Microsoft: the admin is often no member of the workspace.
 */
export async function finishTeamsSignIn({ state: sealed, nonce, code, error }: SignInAnswer): Promise<TeamsSignInOutcome> {
    const state = openSignInState(sealed)
    if (!state || state.nonce !== nonce || !(await mayStillConnect(state))) return refusedSignIn('expired')
    if (error || !code) return refusedSignIn('notAllowed')
    return keepSignIn(createServiceRoleClient(), state, code)
}

async function keepSignIn(supabase: Client, { workspaceId }: TeamsSignInState, code: string): Promise<TeamsSignInOutcome> {
    const signIn = await exchangeSignInCode(code, teamsRedirectUri(appUrl()))
    const { data: existing, error: unread } = await selectMaybeSingle(supabase, 'workspace_apps', ['provider_team_id'] as const, { workspace_id: workspaceId, app_slug: SLUG })
    if (unread) throw new Error(`Failed to read the organization of workspace ${workspaceId}: ${unread.message}`)
    const otherOrganization = !!existing?.provider_team_id && existing.provider_team_id !== signIn.tenantId
    if (otherOrganization) {
        const { data: count, error } = await selectCount(supabase, 'app_connections', { workspace_id: workspaceId, app_slug: SLUG, status: { neq: 'deleted' } })
        if (error) throw new Error(error.message)
        if (count) return refusedSignIn('otherOrganization')
    }
    await ensureWorkspaceApp(supabase, SLUG, workspaceId, null)
    const { error } = await supabase
        .from('workspace_apps')
        .update<WorkspaceAppUpdate>({ provider_team_id: signIn.tenantId, provider_team_name: signIn.organization, provider_credentials: signIn.sealed, updated_at: new Date().toISOString() })
        .eq('workspace_id', workspaceId)
        .eq('app_slug', SLUG)
    if (error) throw new Error(error.message)
    await reportWorkspaceEvent(supabase, workspaceId, 'app_teams_signed_in', { again: !!existing?.provider_team_id })
    return { status: 'connected' }
}

// --- A coworker in Teams ---

type Coworker = { id: string; name: string; description: string | null }

async function coworkerOf(supabase: Client, agentId: string): Promise<Coworker> {
    const { data } = await selectMaybeSingle(supabase, 'agents', ['id', 'name', 'description'] as const, { id: agentId })
    if (!data) throw new AuthorizationError('coworkerNotFound')
    return data
}

async function isInTeams(supabase: Client, workspaceId: number, agentId: string): Promise<boolean> {
    const { data: bindings, error } = await selectMany(supabase, 'app_connection_agents', ['connection_id'] as const, { agent_id: agentId, app_slug: SLUG })
    if (error) throw new Error(`Failed to read whether ${agentId} is in Teams: ${error.message}`)
    if (!bindings?.length) return false
    const { data: count, error: countError } = await selectCount(supabase, 'app_connections', { id: bindings.map(binding => binding.connection_id), workspace_id: workspaceId, status: { neq: 'deleted' } })
    if (countError) throw new Error(`Failed to read whether ${agentId} is in Teams: ${countError.message}`)
    return !!count
}

// A sign-in that cannot publish is said before anything is created at Microsoft.
async function catalogTokenOrRefusal(supabase: Client, workspaceId: number): Promise<{ token: string; tenantId: string }> {
    try {
        return await orgCatalogToken(supabase, workspaceId)
    } catch (err) {
        if (err instanceof TeamsSignInMissing) throw new AppActionError('refused', 'teamsSignInNeeded')
        throw err
    }
}

// Each piece is kept as soon as it exists, so a coworker that fails halfway leaves nothing behind it at
// Microsoft that Rerun could not take off.
async function createAtMicrosoft(supabase: Client, workspaceId: number, connectionId: string, coworker: Coworker, organization: { token: string; tenantId: string }): Promise<void> {
    const { appId, objectId } = await createEntraApp(coworker.name)
    let secrets: TeamsBotSecrets = { tenantId: organization.tenantId, objectId, botName: botNameOf(connectionId), version: 1 }
    const keep = async (more: Partial<TeamsBotSecrets>) => {
        secrets = { ...secrets, ...more }
        await updateConnection(supabase, connectionId, { provider_account_id: appId, provider_credentials: sealBotSecrets(secrets) })
    }
    await keep({})
    await createServicePrincipal(appId)
    await keep(await createBotSecret(objectId))
    await putBot({ botName: secrets.botName, appId, displayName: coworker.name, endpoint: teamsPaths(appUrl(), connectionId).messages })
    await openTeamsChannel(secrets.botName)

    const app = await teamsAppOf({ connectionId, workspaceId, botAppId: appId, version: secrets.version }, coworker)
    await keep({ catalogAppId: await publishOrRefusal(organization.token, coworkerPackage(app, { color: COLOR_ICON, outline: OUTLINE_ICON })) })
}

// Only the catalogue is the organization's: a 403 before it comes from Rerun's own Azure.
async function publishOrRefusal(token: string, zip: Uint8Array): Promise<string> {
    try {
        return await publishApp(token, zip)
    } catch (err) {
        if (!(err instanceof MicrosoftError) || err.status !== 403) throw err
        console.warn('[apps:teams] the organization refused the app', err.code, err.message)
        throw new AppActionError('refused', 'teamsCannotPublish')
    }
}

// Taken out while it was being created, the coworker stays out.
async function markInTeams(supabase: Client, connectionId: string, name: string): Promise<void> {
    const { data, error } = await supabase.from('app_connections').update<ConnectionUpdate>({ status: 'connected', label: name, updated_at: new Date().toISOString() }).eq('id', connectionId).eq('status', 'connecting').select('id').maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) throw new AppActionError('refused', 'teamsAppRefused', { name })
}

function refusalOf(err: unknown, name: string): unknown {
    if (!(err instanceof MicrosoftError)) return err
    console.warn('[apps:teams] Microsoft refused a coworker', err.step, err.status, err.code, err.message)
    return new AppActionError('refused', 'teamsAppRefused', { name })
}

/**
 * Puts a coworker in the organization's Teams: a bot of its own on Rerun's side, then its app in the
 * organization's catalogue, where everyone finds it. Its face follows in the background.
 */
export async function addCoworkerToTeams(agentId: string): Promise<{ connectionId: string }> {
    const { agent: owned } = await assertPermissionOnAgent(agentId, 'apps.connect')
    // A conversation from Teams is shared by everyone in the thread, which one held per member is not.
    if (agentKindPolicy(owned.kind).conversations === 'per-member') throw new AppActionError('refused', 'teamsCoworkersOnly')
    const { workspace, userId, supabase } = await requireWorkspaceContext()
    const coworker = await coworkerOf(supabase, owned.id)
    if (await isInTeams(supabase, workspace.id, coworker.id)) throw new AppActionError('duplicate', 'teamsAlreadyInTeams', { name: coworker.name })
    assertCanConnect(await readCoworkerAppAccess(supabase, workspace.id, SLUG), SLUG)
    const organization = await catalogTokenOrRefusal(supabase, workspace.id)
    if (!(await claimQuota(supabase, workspaceScope(workspace.id), 'coworker_added:teams', [dayKey(new Date())], [DAILY_COWORKERS_ADDED_LIMIT]))) throw new AppActionError('too_many_attempts', 'teamsTooManyAdded')

    const connectionId = await openConnection(supabase, workspace.id, userId, SLUG)
    // Bound at once: a second click finds the coworker already on its way.
    const { error } = await supabase.from('app_connection_agents').insert<BindingInsert>({ agent_id: coworker.id, app_slug: SLUG, connection_id: connectionId, wake_on_events: [...ADDON_EVENTS.teams] })
    if (error) {
        await updateConnection(supabase, connectionId, { status: 'deleted' })
        throw new Error(error.message)
    }
    try {
        await createAtMicrosoft(supabase, workspace.id, connectionId, coworker, organization)
        await markInTeams(supabase, connectionId, coworker.name)
    } catch (err) {
        await takeOut(supabase, workspace.id, connectionId, { justCreated: true })
        throw refusalOf(err, coworker.name)
    }

    await ensureWorkspaceApp(supabase, SLUG, workspace.id, null)
    await installService(coworker.id, PAID_APP_SERVICE_SLUGS.teams, {}, undefined, { kind: 'workspace', workspaceId: workspace.id }).catch(err => console.warn('[apps:teams] the Teams service was not installed', err))
    await syncAppConnector(supabase, coworker.id, SLUG).catch(err => console.warn('[apps:teams] connector left as it was', err))
    markWorkToolConnected(workspace.id)
    await requestTeamsRefresh(connectionId)
    await reportWorkspaceEvent(supabase, workspace.id, 'app_teams_coworker_added', {})
    await reportWorkspaceEvent(supabase, workspace.id, 'app_connected', { workspace_id: workspace.id, app: SLUG, reconnect: false })
    return { connectionId }
}

// The row goes first, which stops the coworker here whatever Microsoft answers. What stays there keeps its
// credentials in the row, and the daily task takes it off.
async function takeOut(supabase: Client, workspaceId: number, connectionId: string, removal?: Removal): Promise<void> {
    await updateConnection(supabase, connectionId, { status: 'deleted', pause_reason: null, paused_until: null })
    await unbindConnection(supabase, workspaceId, connectionId, SLUG)
    const { data: row } = await selectMaybeSingle(supabase, 'app_connections', ['id', 'workspace_id', 'provider_credentials'] as const, { id: connectionId })
    if (row) await removeTeamsBot(supabase, row, removal).catch(err => console.warn('[apps:teams] something of the coworker stays at Microsoft until the daily task', err instanceof Error ? err.message : err))
}

export async function removeCoworkerFromTeams(connectionId: string): Promise<void> {
    const { workspace, supabase } = await requireWorkspaceContext()
    const { data: row } = await selectMaybeSingle(supabase, 'app_connections', ['id', 'status'] as const, { id: connectionId, workspace_id: workspace.id, app_slug: SLUG })
    if (!row || row.status === 'deleted') throw new AuthorizationError('accountNotFound')
    await takeOut(supabase, workspace.id, row.id)
}

/**
 * Forgets the organization's Microsoft 365, with every coworker in its Teams. They leave first: taking an app
 * off the organization's catalogue needs the admin's sign-in.
 */
export async function disconnectTeams(): Promise<void> {
    const { workspace, supabase } = await requireWorkspaceContext()
    const { data: inTeams, error: unread } = await selectAll(supabase, 'app_connections', ['id'] as const, { workspace_id: workspace.id, app_slug: SLUG, status: { neq: 'deleted' } })
    if (unread) throw new Error(`Failed to read who of workspace ${workspace.id} is in Teams: ${unread.message}`)
    const leaving = inTeams ?? []
    await mapWithConcurrency(leaving, LEAVING_AT_ONCE, row => takeOut(supabase, workspace.id, row.id))
    const { error } = await supabase
        .from('workspace_apps')
        .update<WorkspaceAppUpdate>({ provider_team_id: null, provider_team_name: null, provider_credentials: null, updated_at: new Date().toISOString() })
        .eq('workspace_id', workspace.id)
        .eq('app_slug', SLUG)
    if (error) throw new Error(error.message)
    await reportWorkspaceEvent(supabase, workspace.id, 'app_teams_signed_out', { coworkers: leaving.length })
}
