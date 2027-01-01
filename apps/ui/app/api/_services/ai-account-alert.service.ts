import 'server-only'
import { isSignInEnding, RERUN_CONNECTION_ID, RUN_ERROR_CODES, type Brand, type Provider } from '@rerun/contracts'
import { dayAndMonth } from '@rerun/i18n/format'
import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'
import { brandAppUrl } from '@/lib/brand/urls'
import { workspaceBrand } from '@/lib/brand/workspace'
import { alertBanner, alertHeadBannerByLocale, BANNER_WARM_BACKGROUND_MS } from '@/lib/email/board-banner'
import { AI_PROVIDER_PARAM, PLAN_PROVIDERS, planName, RECONNECT_PARAM } from '@/lib/engine/ai-sources'
import { getAgent, getConnectionUsage, listConnections } from '@/lib/engine/client'
import type { BoxConnection, EngineConnection } from '@/lib/engine/types'
import { copyToShippedForemanRow } from '@/lib/foreman/conversation'
import { causeAlertBoard } from '@/lib/og/alert-crew'
import { WORKSPACE_PARAM } from '@/lib/workspace/workspace-header'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { inBatches, selectAll, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

import { adminsToAlert, resolveAlert, sendAlert } from './admin-alert.service'
import { sendAccountSignedOutEmail } from './email.service'
import { findWorkspaceEngine } from './workspace-engine.service'
import { MEMBER_MENTIONED_EVENT } from '@/lib/notifications/mention'
import { aiAccountStateKey, emitConnectionEvent } from '@/lib/webhooks/hub-events'

type Client = SupabaseClient<Database>

// What closes an alert is a request of the engine, sent once. Were it lost, the account would never be
// alerted about again: past a month, an alert left open no longer counts.
const FORGOTTEN_AFTER_MS = 30 * 24 * 60 * 60_000
// Each coworker's model is one request to the machine, which has runs of its own to serve.
const AGENTS_AT_A_TIME = 6

// A sign-in lasts about a month: the warning about the next one is another warning.
const ENDING_FORGOTTEN_AFTER_MS = 14 * 24 * 60 * 60_000

const alertKeyPrefix = (workspaceId: number) => `workspace:${workspaceId}:ai-account:`

const isRejected = (connection: BoxConnection) => connection.id !== RERUN_CONNECTION_ID && connection.credentialRejected

/**
 * A run was turned away by its provider: the admins hear once which account it was, whichever of its
 * runs fail next. `provider` is the one the run named; an engine that names none has every account read.
 */
export async function alertSignedOutAccounts(workspaceId: number, provider: string | null): Promise<void> {
    try {
        const engine = await findWorkspaceEngine(workspaceId)
        if (!engine) return
        const { connections } = await listConnections(engine.conn)
        const supabase = createServiceRoleClient()
        for (const connection of connections) {
            if (!isRejected(connection) || (provider && connection.provider !== provider)) continue
            void emitConnectionEvent({ workspaceId, stateKey: aiAccountStateKey(connection.provider) }, 'connection.expired', { kind: 'ai_provider', key: connection.id, label: planName(connection) })
            await alertSignedOut(supabase, workspaceId, engine.conn, connection)
        }
    } catch (err) {
        console.error('[ai-account] failed to alert about an account', workspaceId, err)
    }
}

async function alertSignedOut(supabase: Client, workspaceId: number, conn: EngineConnection, connection: BoxConnection): Promise<void> {
    const brand = await workspaceBrand(workspaceId)
    const alert = { workspaceId, permission: 'ai.providers' as const, key: `${alertKeyPrefix(workspaceId)}${connection.id}`, awayOnly: true, reopenAfterMs: FORGOTTEN_AFTER_MS, brand }
    const adminIds = await adminsToAlert(supabase, alert)
    if (!adminIds.length) return

    const [{ data: workspace }, { stopped, backedUp }] = await Promise.all([selectMaybeSingle(supabase, 'workspaces', ['name'] as const, { id: workspaceId }), coworkersOnIt(supabase, workspaceId, conn, connection.id)])
    const board = stopped.length ? causeAlertBoard(supabase, workspaceId, connection.provider, stopped.map(agent => agent.id)) : null
    const boardUrl = await alertBanner(board, BANNER_WARM_BACKGROUND_MS, brand)
    const headFor = boardUrl ? null : alertHeadBannerByLocale({ subject: { provider: connection.provider }, state: 'signedOut' }, { brand, workspaceId }, BANNER_WARM_BACKGROUND_MS)
    await sendAlert(supabase, alert, adminIds, async ({ to, locale, unsubscribeUrl }) =>
        sendAccountSignedOutEmail({
            to,
            kind: connection.planEnded ? 'plan' : isSubscription(connection.provider) ? 'subscription' : 'key',
            account: planName(connection),
            coworkers: stopped.map(agent => agent.name),
            backedUp,
            workspaceName: workspace?.name ?? null,
            reconnectUrl: accountUrl(brand, workspaceId, RECONNECT_PARAM, connection.id),
            boardUrl,
            headUrl: await headFor?.(locale),
            unsubscribeUrl,
            locale,
            brand,
        }),
    )
}

const accountUrl = (brand: Brand, workspaceId: number, param: typeof RECONNECT_PARAM | typeof AI_PROVIDER_PARAM, connectionId: string) => `${brandAppUrl(brand)}/?${WORKSPACE_PARAM}=${workspaceId}&${param}=${encodeURIComponent(connectionId)}`

/**
 * The sign-in of an account ends within days: the admins hear once, in time to sign in again before
 * its coworkers stop. Under a key of its own, which a run that goes through does not close, and even
 * to an admin who has the app open: nothing on their screen has stopped.
 */
export async function alertEndingSignIn(workspaceId: number, connectionId: string): Promise<void> {
    try {
        const engine = await findWorkspaceEngine(workspaceId)
        if (!engine) return
        const connection = (await listConnections(engine.conn)).connections.find(({ id }) => id === connectionId)
        const endsAt = connection?.signInEndsAt
        if (!endsAt || !isSignInEnding(connection)) return

        const supabase = createServiceRoleClient()
        const brand = await workspaceBrand(workspaceId)
        const alert = { workspaceId, permission: 'ai.providers' as const, key: `workspace:${workspaceId}:ai-sign-in-ending:${connectionId}`, reopenAfterMs: ENDING_FORGOTTEN_AFTER_MS, brand }
        const adminIds = await adminsToAlert(supabase, alert)
        if (!adminIds.length) return

        const { data: workspace } = await selectMaybeSingle(supabase, 'workspaces', ['name'] as const, { id: workspaceId })
        const headFor = alertHeadBannerByLocale({ subject: { provider: connection.provider }, state: 'notice' }, { brand, workspaceId }, BANNER_WARM_BACKGROUND_MS)
        await sendAlert(supabase, alert, adminIds, async ({ to, locale, unsubscribeUrl }) =>
            sendAccountSignedOutEmail({
                to,
                kind: 'ending',
                account: planName(connection),
                coworkers: [],
                endsOn: dayAndMonth(endsAt, locale),
                workspaceName: workspace?.name ?? null,
                reconnectUrl: accountUrl(brand, workspaceId, AI_PROVIDER_PARAM, connectionId),
                headUrl: await headFor(locale),
                unsubscribeUrl,
                locale,
                brand,
            }),
        )
    } catch (err) {
        console.error('[ai-account] failed to warn about a sign-in that ends', workspaceId, err)
    }
}

const isSubscription = (provider: Provider) => (PLAN_PROVIDERS as Provider[]).includes(provider)

// The coworkers on the account: whose own model runs on it, or one of whose scheduled tasks or triggers
// does. One is stopped unless a backup now serves its model (`servedConnectionId`, which an engine
// older than it does not send). `backedUp`: some ran on it and backups carry every one of them.
async function coworkersOnIt(supabase: Client, workspaceId: number, conn: EngineConnection, connectionId: string): Promise<{ stopped: { id: string; name: string }[]; backedUp: boolean }> {
    const { data: agents } = await selectMany(supabase, 'agents', ['id', 'name', 'engine_agent_id'] as const, { workspace_id: workspaceId, kind: 'coworker', disabled_at: { isNull: true } }, { column: 'created_at', ascending: true })
    const usage = await getConnectionUsage(conn, connectionId).catch(() => null)
    const automated = new Set(usage?.automations.map(automation => automation.agentId))

    type OnIt = 'stopped' | 'backed-up' | null
    const onIt = async (engineAgentId: string): Promise<OnIt> => {
        const detail = await getAgent(conn, engineAgentId).catch(() => null)
        if (detail?.resolvedConnectionId === connectionId) return (detail.servedConnectionId ?? connectionId) === connectionId ? 'stopped' : 'backed-up'
        return automated.has(engineAgentId) ? 'stopped' : null
    }
    const stopped: { id: string; name: string }[] = []
    let backedUp = 0
    const known = (agents ?? []).filter(agent => agent.name.trim())
    for (let start = 0; start < known.length; start += AGENTS_AT_A_TIME) {
        const batch = known.slice(start, start + AGENTS_AT_A_TIME)
        const states = await Promise.all(batch.map(agent => (agent.engine_agent_id ? onIt(agent.engine_agent_id) : null)))
        stopped.push(...batch.filter((_, index) => states[index] === 'stopped').map(agent => ({ id: agent.id, name: agent.name.trim() })))
        backedUp += states.filter(state => state === 'backed-up').length
    }
    return { stopped, backedUp: backedUp > 0 && stopped.length === 0 }
}

/**
 * An account was connected, or a run went through on one of `provider`: the alerts about those that work
 * again close, so the next stop is heard of. A run only speaks for the accounts of its own provider: a
 * machine that restarted no longer knows which accounts were refused until a run fails on them.
 */
export async function closeReconnectedAccounts(workspaceId: number, provider?: string): Promise<void> {
    try {
        const supabase = createServiceRoleClient()
        const prefix = alertKeyPrefix(workspaceId)
        const { data: open } = await selectMany(supabase, 'notification_incidents', ['source_key'] as const, { source_key: { ilike: `${prefix}%` }, resolved_at: { isNull: true } })
        const keys = [...new Set((open ?? []).map(incident => incident.source_key))]
        if (!keys.length) return

        const engine = await findWorkspaceEngine(workspaceId)
        if (!engine) return
        const { connections } = await listConnections(engine.conn)
        const stillStopped = new Set(connections.filter(connection => isRejected(connection) || (provider && connection.provider !== provider)).map(connection => `${prefix}${connection.id}`))
        for (const key of keys) if (!stillStopped.has(key)) await resolveAlert(supabase, key)
    } catch (err) {
        console.error('[ai-account] failed to close the alerts of a reconnected account', workspaceId, err)
    }
}

/**
 * An account was connected again: the conversations its refusal stopped leave « To handle ». A
 * scheduled run's conversation gets no next run to clear it, so it would stay in error for good. Only
 * those whose last word is that refusal, on that provider (any, when the engine names none): an error
 * of another kind still waits on the user. A refusal names its provider, not its account, so while
 * another account of that provider is still turned away, none is released.
 */
export async function releaseSignedOutSessions(workspaceId: number, provider: string | null): Promise<void> {
    const failedTo = (what: string, err: unknown) => console.error(`[ai-account] failed to ${what} of a reconnected account`, workspaceId, err)
    try {
        const engine = await findWorkspaceEngine(workspaceId)
        if (!engine) return
        const { connections } = await listConnections(engine.conn)
        if (connections.some(connection => isRejected(connection) && (!provider || connection.provider === provider))) return

        const supabase = createServiceRoleClient()
        const { data: agents, error: agentsError } = await selectAll(supabase, 'agents', ['id', 'kind'] as const, { workspace_id: workspaceId })
        if (agentsError) return failedTo('read the coworkers', agentsError)
        const agentIds = (agents ?? []).map(agent => agent.id)
        if (!agentIds.length) return
        const chief = new Set((agents ?? []).filter(agent => agent.kind === 'foreman').map(agent => agent.id))

        const { data: failed, error: failedError } = await selectAll(supabase, 'sessions', ['id', 'agent_id', 'engine_session_id'] as const, { agent_id: agentIds, status: 'error' })
        if (failedError) return failedTo('read the conversations in error', failedError)
        const stopped = (failed ?? []).filter((session): session is typeof session & { engine_session_id: string } => !!session.engine_session_id)
        if (!stopped.length) return

        const lastWord = new Map<string, { kind: string; metadata: unknown }>()
        for (const batch of inBatches(stopped)) {
            const { data: notifications, error } = await selectAll(supabase, 'notifications', ['agent_id', 'engine_session_id', 'kind', 'metadata'] as const, { agent_id: [...new Set(batch.map(session => session.agent_id))], engine_session_id: batch.map(session => session.engine_session_id), kind: { neq: 'done' }, event: { neq: MEMBER_MENTIONED_EVENT } }, { column: 'created_at', ascending: false })
            if (error) return failedTo('read the notifications', error)
            for (const notification of notifications ?? []) {
                const key = `${notification.agent_id}:${notification.engine_session_id}`
                if (!lastWord.has(key)) lastWord.set(key, notification)
            }
        }
        const refusedHere = (metadata: unknown) => {
            const { errorCode, provider: refusedProvider } = (metadata ?? {}) as { errorCode?: unknown; provider?: unknown }
            return errorCode === RUN_ERROR_CODES.unauthorized && (!provider || refusedProvider === provider)
        }
        const released = stopped.filter(session => {
            const last = lastWord.get(`${session.agent_id}:${session.engine_session_id}`)
            return last?.kind === 'error' && refusedHere(last.metadata)
        })
        const chiefSessions = new Set(released.filter(session => chief.has(session.agent_id)).map(session => session.id))

        for (const batch of inBatches(released.map(session => session.id))) {
            // The status filter is the race guard: a conversation back at work since belongs to its run.
            const { data: updated, error } = await supabase.from('sessions').update<Database['public']['Tables']['sessions']['Update']>({ status: 'idle' }).in('id', batch).eq('status', 'error').select('id')
            if (error) failedTo('release the conversations', error)
            for (const row of updated ?? []) if (chiefSessions.has(row.id)) await copyToShippedForemanRow(row.id)
        }
    } catch (err) {
        failedTo('release the conversations', err)
    }
}
