import 'server-only'
import { markWorkToolConnected } from '@/app/api/_services/getting-started.service'
import { ADDON_EVENTS, agentKindPolicy, reportBestEffortFailure } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { AuthorizationError, requireWorkspaceContext } from '@/app/api/_auth/ownership'
import type { Database } from '@/app/api/database.types'
import { AppActionError, assertCanConnect, claimLoginAttempt, ensureWorkspaceApp, openConnection } from '@/app/api/_services/apps.service'
import { readCoworkerAppAccess } from '@/app/api/_services/coworker-app-access.service'
import { reportWorkspaceEvent } from '@/lib/apps/analytics'
import { syncAppConnector, unbindConnection } from '@/lib/apps/bindings'
import { updateConnection } from '@/lib/apps/connections'
import { SlackApiError, createApp, exchangeOAuthCode, revokeToken } from '@/lib/apps/slack/client'
import { SlackConfigTokenMissing, adoptConfigToken, freshConfigToken } from '@/lib/apps/slack/config-token'
import { openAppSecrets, removeSlackApp, sealAppSecrets } from '@/lib/apps/slack/connections'
import { requestSlackIcon } from '@/lib/apps/slack/icon-request'
import { SLACK_BOT_SCOPES, coworkerManifest, slackPaths } from '@/lib/apps/slack/manifest'
import { slackHubUrl } from '@/lib/apps/slack/profile'
import { openOAuthState, sealOAuthState, type SlackOAuthState } from '@/lib/apps/slack/oauth-state'
import { workspaceBrand } from '@/lib/brand/workspace'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { installService } from './services.service'

type Client = SupabaseClient<Database>
type WorkspaceAppInsert = Database['public']['Tables']['workspace_apps']['Insert']
type WorkspaceAppUpdate = Database['public']['Tables']['workspace_apps']['Update']
type BindingInsert = Database['public']['Tables']['app_connection_agents']['Insert']

const SLUG = 'slack' as const
const SERVICE_SLUG = 'slack-pro'

// --- The customer's Slack ---

export type SlackWorkspaceView = { teamId: string | null; teamName: string | null; tokenReady: boolean }

export async function getSlackWorkspace(): Promise<SlackWorkspaceView> {
    const { workspace, supabase } = await requireWorkspaceContext()
    const { data } = await selectMaybeSingle(supabase, 'workspace_apps', ['provider_team_id', 'provider_team_name', 'provider_credentials'] as const, { workspace_id: workspace.id, app_slug: SLUG })
    return { teamId: data?.provider_team_id ?? null, teamName: data?.provider_team_name ?? null, tokenReady: !!data?.provider_credentials }
}

async function liveSlackConnections(supabase: Client, workspaceId: number) {
    const { data } = await selectMany(supabase, 'app_connections', ['id', 'status'] as const, { workspace_id: workspaceId, app_slug: SLUG, status: { neq: 'deleted' } })
    return data ?? []
}

/**
 * Keeps the configuration token pair an admin generated on api.slack.com/apps. It is checked by
 * rotating it once, so a wrong or used pair is refused before anything is written. A token of
 * another Slack is refused while coworkers of the first one are still there.
 */
export async function connectSlackWorkspace(refreshToken: string): Promise<{ teamId: string }> {
    const { workspace, supabase } = await requireWorkspaceContext()
    assertCanConnect(await readCoworkerAppAccess(supabase, workspace.id, SLUG), SLUG)

    let adopted: Awaited<ReturnType<typeof adoptConfigToken>>
    try {
        adopted = await adoptConfigToken(refreshToken.trim())
    } catch (err) {
        if (err instanceof SlackApiError) throw new AppActionError('refused', 'slackTokenRefused')
        throw err
    }

    const { data: existing } = await selectMaybeSingle(supabase, 'workspace_apps', ['provider_team_id', 'provider_team_name', 'provider_credentials'] as const, { workspace_id: workspace.id, app_slug: SLUG })
    if (existing?.provider_team_id && existing.provider_team_id !== adopted.teamId && (await liveSlackConnections(supabase, workspace.id)).length > 0) {
        throw new AppActionError('refused', 'slackTokenOtherTeam', { team: existing.provider_team_name ?? existing.provider_team_id })
    }

    const now = new Date().toISOString()
    const columns = { provider_team_id: adopted.teamId, provider_credentials: adopted.sealed, updated_at: now }
    if (existing) {
        // The name is the one of the Slack a coworker was last allowed in: another Slack has none yet.
        const otherTeam = !!existing.provider_team_id && existing.provider_team_id !== adopted.teamId
        const { error } = await supabase.from('workspace_apps').update<WorkspaceAppUpdate>(otherTeam ? { ...columns, provider_team_name: null } : columns).eq('workspace_id', workspace.id).eq('app_slug', SLUG)
        if (error) throw new Error(error.message)
    } else {
        const { error } = await supabase.from('workspace_apps').insert<WorkspaceAppInsert>({ workspace_id: workspace.id, app_slug: SLUG, status: 'active', ...columns })
        if (error) throw new Error(error.message)
    }
    await reportWorkspaceEvent(supabase, workspace.id, 'app_slack_token_saved', { replaced: !!existing?.provider_credentials })
    return { teamId: adopted.teamId }
}

// --- A coworker in Slack ---

type CoworkerRow = { id: string; name: string; description: string | null; engine_agent_id: string | null }

async function coworkerOf(supabase: Client, agentId: string): Promise<CoworkerRow> {
    const { data } = await selectMaybeSingle(supabase, 'agents', ['id', 'name', 'description', 'engine_agent_id'] as const, { id: agentId })
    if (!data) throw new AuthorizationError('coworkerNotFound')
    return data
}

async function manifestFor(workspaceId: number, connectionId: string, coworker: CoworkerRow) {
    return coworkerManifest({ connectionId, name: coworker.name, role: coworker.description, brandName: (await workspaceBrand(workspaceId)).name, hubUrl: await slackHubUrl(workspaceId) })
}

function authorizeUrlOf(baseUrl: string, state: string): string {
    const url = new URL(baseUrl)
    url.searchParams.set('state', state)
    return url.toString()
}

async function configTokenOrRefusal(supabase: Client, workspaceId: number): Promise<string> {
    try {
        return await freshConfigToken(supabase, workspaceId)
    } catch (err) {
        if (err instanceof SlackConfigTokenMissing) throw new AppActionError('refused', 'slackTokenNeeded')
        throw err
    }
}

export type SlackCoworkerConnection = { connectionId: string; status: string }

async function coworkerConnection(supabase: Client, workspaceId: number, agentId: string): Promise<SlackCoworkerConnection | null> {
    const { data: bindings } = await selectMany(supabase, 'app_connection_agents', ['connection_id'] as const, { agent_id: agentId, app_slug: SLUG })
    if (!bindings?.length) return null
    const { data: rows } = await selectMany(supabase, 'app_connections', ['id', 'status'] as const, { id: bindings.map(binding => binding.connection_id), workspace_id: workspaceId, status: { neq: 'deleted' } }, { column: 'created_at', ascending: false }, 1)
    return rows?.[0] ? { connectionId: rows[0].id, status: rows[0].status } : null
}

export type AddToSlackOutcome = { connectionId: string; authorizeUrl: string }

/**
 * Creates the coworker's own app in the workspace's Slack and answers the link that allows it. A
 * coworker already on its way (waiting to be allowed, or to be allowed again) gets a fresh link to
 * the same app.
 */
export async function addCoworkerToSlack(agentId: string): Promise<AddToSlackOutcome> {
    const { agent: owned } = await assertPermissionOnAgent(agentId, 'apps.connect')
    // A conversation from Slack is shared by everyone in the thread, which one held per member is not.
    if (agentKindPolicy(owned.kind).conversations === 'per-member') throw new AppActionError('refused', 'slackCoworkersOnly')
    const { workspace, userId, supabase } = await requireWorkspaceContext()
    const coworker = await coworkerOf(supabase, owned.id)

    const current = await coworkerConnection(supabase, workspace.id, coworker.id)
    if (current && (current.status === 'connecting' || current.status === 'needs_reconnect')) {
        const { data: row } = await selectMaybeSingle(supabase, 'app_connections', ['provider_credentials'] as const, { id: current.connectionId })
        const secrets = openAppSecrets(row?.provider_credentials ?? null)
        if (secrets) return { connectionId: current.connectionId, authorizeUrl: authorizeUrlOf(authorizeBaseUrl(secrets.clientId), sealOAuthState({ connectionId: current.connectionId, workspaceId: workspace.id, userId })) }
    }
    if (current) throw new AppActionError('duplicate', 'slackAlreadyInSlack', { name: coworker.name })

    assertCanConnect(await readCoworkerAppAccess(supabase, workspace.id, SLUG), SLUG)
    const configToken = await configTokenOrRefusal(supabase, workspace.id)
    await claimLoginAttempt(supabase, workspace.id, SLUG)

    const connectionId = await openConnection(supabase, workspace.id, userId, SLUG)
    let created: Awaited<ReturnType<typeof createApp>>
    try {
        created = await createApp(configToken, await manifestFor(workspace.id, connectionId, coworker))
    } catch (err) {
        await updateConnection(supabase, connectionId, { status: 'deleted' })
        if (err instanceof SlackApiError) {
            console.warn('[apps:slack] Slack refused the app', err.code, JSON.stringify(err.details))
            throw new AppActionError('refused', 'slackAppRefused', { name: coworker.name })
        }
        throw err
    }

    await updateConnection(supabase, connectionId, {
        label: coworker.name,
        provider_account_id: created.appId,
        provider_webhook_secret: created.signingSecret,
        provider_credentials: sealAppSecrets({ clientId: created.clientId, clientSecret: created.clientSecret }),
    })
    const { error } = await supabase.from('app_connection_agents').insert<BindingInsert>({ agent_id: coworker.id, app_slug: SLUG, connection_id: connectionId, wake_on_events: [...ADDON_EVENTS.slack] })
    if (error) throw new Error(error.message)

    await requestSlackIcon(connectionId)
    await reportWorkspaceEvent(supabase, workspace.id, 'app_slack_coworker_added', {})
    return { connectionId, authorizeUrl: authorizeUrlOf(created.authorizeUrl, sealOAuthState({ connectionId, workspaceId: workspace.id, userId })) }
}

// Slack's own allow page for an app, the one apps.manifest.create answers: the app and what it asks for.
function authorizeBaseUrl(clientId: string): string {
    const url = new URL('https://slack.com/oauth/v2/authorize')
    url.searchParams.set('client_id', clientId)
    url.searchParams.set('scope', SLACK_BOT_SCOPES.join(','))
    return url.toString()
}

type SlackAuthorizationOutcome = { status: 'connected'; agentName: string } | { status: 'refused' | 'invalid'; code: 'slackNotAllowed' | 'slackLinkExpired' | 'slackAllowedInOtherSlack' | 'connectionFailedRetry'; agentName: string | null }

// `workspaceId` says which app the person goes back to, the workspace's own brand. Null when the
// state names none.
export type SlackAuthorization = SlackAuthorizationOutcome & { workspaceId: number | null }

/**
 * Slack's answer once someone allowed (or refused) a coworker's app: the code is traded for the bot
 * token, the app checked to be the one this row created and to sit in the workspace's Slack. Runs
 * from the callback route with the sealed state as its only authority.
 */
// `origin` is where Slack sent the browser back: the code is only traded against that same address,
// Rerun's or an agency's, whichever the app's manifest named when it was created.
export async function finishSlackAuthorization({ state: sealedState, code, error: slackError, origin }: { state: string | null; code: string | null; error: string | null; origin: string }): Promise<SlackAuthorization> {
    const state = openOAuthState(sealedState)
    if (!state) return { status: 'invalid', code: 'slackLinkExpired', agentName: null, workspaceId: null }
    return { ...(await settleSlackAuthorization(state, code, slackError, origin)), workspaceId: state.workspaceId }
}

async function settleSlackAuthorization(state: SlackOAuthState, code: string | null, slackError: string | null, origin: string): Promise<SlackAuthorizationOutcome> {
    const supabase = createServiceRoleClient()
    const { data: row } = await selectMaybeSingle(supabase, 'app_connections', ['id', 'status', 'label', 'provider_account_id', 'provider_credentials'] as const, { id: state.connectionId, workspace_id: state.workspaceId, app_slug: SLUG })
    if (!row || (row.status !== 'connecting' && row.status !== 'needs_reconnect')) return { status: 'invalid', code: 'slackLinkExpired', agentName: row?.label ?? null }
    if (slackError || !code) return { status: 'refused', code: 'slackNotAllowed', agentName: row.label }

    const secrets = openAppSecrets(row.provider_credentials)
    if (!secrets || !row.provider_account_id) return { status: 'invalid', code: 'slackLinkExpired', agentName: row.label }

    let grant: Awaited<ReturnType<typeof exchangeOAuthCode>>
    try {
        grant = await exchangeOAuthCode(secrets.clientId, secrets.clientSecret, code, slackPaths(origin, row.id).oauthRedirect)
    } catch (err) {
        console.warn('[apps:slack] the OAuth code was refused', err instanceof SlackApiError ? err.code : err)
        return { status: 'refused', code: 'connectionFailedRetry', agentName: row.label }
    }

    const { data: app } = await selectMaybeSingle(supabase, 'workspace_apps', ['provider_team_id'] as const, { workspace_id: state.workspaceId, app_slug: SLUG })
    if (grant.appId !== row.provider_account_id || (app?.provider_team_id && grant.teamId !== app.provider_team_id)) {
        await revokeToken(grant.botToken).catch(err => reportBestEffortFailure(err, 'slack token not revoked'))
        return { status: 'refused', code: 'slackAllowedInOtherSlack', agentName: row.label }
    }

    const reconnecting = row.status === 'needs_reconnect'
    if (!reconnecting) await ensureWorkspaceApp(supabase, SLUG, state.workspaceId, null)

    await supabase.from('workspace_apps').update<WorkspaceAppUpdate>({ provider_team_id: grant.teamId, provider_team_name: grant.teamName, updated_at: new Date().toISOString() }).eq('workspace_id', state.workspaceId).eq('app_slug', SLUG)
    await updateConnection(supabase, row.id, {
        status: 'connected',
        provider_member_id: grant.botUserId,
        provider_credentials: sealAppSecrets({ ...secrets, botToken: grant.botToken }),
        connected_by: state.userId,
        pause_reason: null,
        paused_until: null,
    })

    const { data: binding } = await selectMaybeSingle(supabase, 'app_connection_agents', ['agent_id'] as const, { connection_id: row.id })
    if (binding) {
        await installService(binding.agent_id, SERVICE_SLUG, {}, undefined, { kind: 'workspace', workspaceId: state.workspaceId }).catch(err => console.warn('[apps:slack] the Slack service was not installed', err))
        await syncAppConnector(supabase, binding.agent_id, SLUG).catch(err => console.warn('[apps:slack] connector left as it was', err))
    }
    markWorkToolConnected(state.workspaceId)
    await reportWorkspaceEvent(supabase, state.workspaceId, 'app_connected', { workspace_id: state.workspaceId, app: SLUG, reconnect: reconnecting })
    return { status: 'connected', agentName: row.label ?? '' }
}

/**
 * Takes the coworker out of Slack: its app is revoked and deleted there, its row deleted here. When the
 * Slack app cannot be deleted now (no configuration token), the row still goes and the daily task
 * deletes the app once a token is back.
 */
export async function removeCoworkerFromSlack(connectionId: string): Promise<void> {
    const { workspace, supabase } = await requireWorkspaceContext()
    const { data: row } = await selectMaybeSingle(supabase, 'app_connections', ['id', 'workspace_id', 'status', 'provider_account_id', 'provider_credentials'] as const, { id: connectionId, workspace_id: workspace.id, app_slug: SLUG })
    if (!row || row.status === 'deleted') throw new AuthorizationError('accountNotFound')
    await updateConnection(supabase, row.id, { status: 'deleted', pause_reason: null, paused_until: null })
    await unbindConnection(supabase, workspace.id, row.id, SLUG)
    await removeSlackApp(supabase, row).catch(err => console.warn('[apps:slack] the app stays in Slack until the daily task', err instanceof Error ? err.message : err))
}

