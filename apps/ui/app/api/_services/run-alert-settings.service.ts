import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'
import { alertCovers, ESTIMATE_WINDOW_MS, estimateFirings, normalizeRunAlerts, RUN_ALERT_EVENT, type RunAlert, type RunEnd, type WaitingRequest } from '@/lib/notifications/run-alerts'
import { inBatches, selectAll, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { toJson } from '@rerun/db/json'

import { coworkersReachedBy, ROUTINE_END_EVENTS, routineOf, RUN_END_EVENTS, workspaceCoworkers } from './run-alert.service'

type Client = SupabaseClient<Database>
type MemberUpdate = Database['public']['Tables']['workspace_members']['Update']

export type AlertOwner = { workspaceId: number; userId: string; role: Database['public']['Enums']['workspace_role']; roleId?: string | null; boxScope: string; organizationStaff?: boolean }

export async function readRunAlerts(supabase: Client, { workspaceId, userId }: AlertOwner): Promise<RunAlert[]> {
    const { data, error } = await selectMaybeSingle(supabase, 'workspace_members', ['run_alerts'] as const, { workspace_id: workspaceId, user_id: userId })
    if (error) throw new Error(error.message)
    return normalizeRunAlerts(data?.run_alerts)
}

export async function writeRunAlerts(supabase: Client, { workspaceId, userId }: Pick<AlertOwner, 'workspaceId' | 'userId'>, alerts: RunAlert[]): Promise<void> {
    const { error } = await supabase
        .from('workspace_members')
        .update<MemberUpdate>({ run_alerts: toJson(alerts) })
        .eq('workspace_id', workspaceId)
        .eq('user_id', userId)
    if (error) throw new Error(error.message)
}

// The one-click link at the bottom of an alert's email: every alert the person set, in every workspace,
// keeps showing in the app and stops emailing.
export async function stopAlertEmails(supabase: Client, userId: string): Promise<void> {
    const { data, error } = await selectAll(supabase, 'workspace_members', ['workspace_id', 'run_alerts'] as const, { user_id: userId })
    if (error) throw new Error(error.message)
    for (const member of data ?? []) {
        const alerts = normalizeRunAlerts(member.run_alerts)
        if (!alerts.some(alert => alert.email)) continue
        await writeRunAlerts(supabase, { workspaceId: member.workspace_id, userId }, alerts.map(alert => ({ ...alert, email: false })))
    }
}

// The "Went off N times this week" of each rule: the rows its firings left for this member.
export async function firedThisWeek(supabase: Client, { workspaceId, userId }: AlertOwner, now: number = Date.now()): Promise<Record<string, number>> {
    const { data, error } = await selectAll(supabase, 'notifications', ['metadata'] as const, {
        workspace_id: workspaceId,
        event: RUN_ALERT_EVENT,
        recipients: { contains: { [userId]: 'workspace' } },
        created_at: { gte: new Date(now - ESTIMATE_WINDOW_MS).toISOString() },
    })
    if (error) throw new Error(error.message)
    const fired: Record<string, number> = {}
    for (const row of data ?? []) {
        const alertId = (row.metadata as { alertId?: unknown } | null)?.alertId
        if (typeof alertId === 'string') fired[alertId] = (fired[alertId] ?? 0) + 1
    }
    return fired
}

// The rule replayed on the last 7 days of the coworkers this member sees, with the very functions that
// decide when it goes off. Null when the history cannot tell.
export async function estimateRunAlert(supabase: Client, owner: AlertOwner, alert: RunAlert, now: number = Date.now()): Promise<number | null> {
    const coworkers = await workspaceCoworkers(supabase, owner.workspaceId)
    const reached = (await coworkersReachedBy(supabase, owner.workspaceId, coworkers, [{ user_id: owner.userId, role: owner.role, role_id: owner.roleId, box_scope: owner.boxScope }])).get(owner.userId)
    const agentIds = [...(reached ?? [])]
    if (!agentIds.length) return 0
    const since = new Date(now - ESTIMATE_WINDOW_MS).toISOString()
    if (alert.kind === 'failures') return estimateFirings(alert, { ends: await failedRuns(supabase, owner.workspaceId, agentIds, since), requests: [] }, now)
    if (alert.kind === 'routine') {
        const { ends, unsure } = await routineRuns(supabase, owner.workspaceId, agentIds, since)
        if (alert.threshold > 1 && ends.some(end => unsure.has(end.routine ?? '') && alertCovers(alert, end.agentId))) return null
        return estimateFirings(alert, { ends, requests: [] }, now)
    }
    return estimateFirings(alert, { ends: [], requests: await answeredRequests(supabase, owner.workspaceId, agentIds, since) }, now)
}

async function failedRuns(supabase: Client, workspaceId: number, agentIds: string[], since: string): Promise<RunEnd[]> {
    const { data, error } = await selectAll(supabase, 'notifications', ['agent_id', 'created_at'] as const, { workspace_id: workspaceId, agent_id: agentIds, kind: 'error', event: RUN_END_EVENTS, created_at: { gte: since } })
    if (error) throw new Error(error.message)
    return (data ?? []).flatMap(row => (row.agent_id ? [{ at: Date.parse(row.created_at), agentId: row.agent_id, failed: true, routine: null }] : []))
}

// A script set to speak only when it fails leaves no row when it works: one with failures and no
// success in sight may have had successes between them, which `unsure` names.
async function routineRuns(supabase: Client, workspaceId: number, agentIds: string[], since: string): Promise<{ ends: RunEnd[]; unsure: Set<string> }> {
    const { data, error } = await selectAll(supabase, 'notifications', ['agent_id', 'created_at', 'kind', 'event', 'metadata'] as const, { workspace_id: workspaceId, agent_id: agentIds, kind: ['done', 'error'], event: ROUTINE_END_EVENTS, created_at: { gte: since } })
    if (error) throw new Error(error.message)
    const ends: RunEnd[] = []
    const scripts = new Set<string>()
    for (const row of data) {
        const metadata = row.metadata as Record<string, unknown> | null
        const routine = row.agent_id ? routineOf(row.event, metadata) : null
        if (!row.agent_id || !routine) continue
        const key = `${row.agent_id}:${routine.field}:${routine.slug}`
        ends.push({ at: Date.parse(row.created_at), agentId: row.agent_id, failed: row.kind === 'error', routine: key })
        if (metadata?.script === true) scripts.add(key)
    }
    const worked = new Set(ends.filter(end => !end.failed).map(end => end.routine))
    return { ends, unsure: new Set([...scripts].filter(routine => !worked.has(routine))) }
}

// A request is answered when its conversation moves on: the end of the run that follows it, or the next
// request. One with nothing after it is counted only while its conversation still waits.
async function answeredRequests(supabase: Client, workspaceId: number, agentIds: string[], since: string): Promise<WaitingRequest[]> {
    const { data: asks, error } = await selectAll(supabase, 'notifications', ['id', 'agent_id', 'engine_session_id', 'created_at'] as const, { workspace_id: workspaceId, agent_id: agentIds, kind: ['approval', 'question'], created_at: { gte: since } })
    if (error) throw new Error(error.message)
    const sessionIds = [...new Set((asks ?? []).flatMap(ask => (ask.engine_session_id ? [ask.engine_session_id] : [])))]
    if (!sessionIds.length) return []
    const ends: { engine_session_id: string | null; created_at: string }[] = []
    const stillWaiting = new Set<string>()
    for (const batch of inBatches(sessionIds)) {
        const [endRows, waitingRows] = await Promise.all([
            selectAll(supabase, 'notifications', ['engine_session_id', 'created_at'] as const, { workspace_id: workspaceId, engine_session_id: batch, event: RUN_END_EVENTS, created_at: { gte: since } }),
            selectAll(supabase, 'sessions', ['engine_session_id'] as const, { agent_id: agentIds, engine_session_id: batch, status: ['awaiting_approval', 'awaiting_question'] }),
        ])
        if (endRows.error) throw new Error(endRows.error.message)
        if (waitingRows.error) throw new Error(waitingRows.error.message)
        ends.push(...endRows.data)
        for (const session of waitingRows.data) stillWaiting.add(session.engine_session_id)
    }
    return (asks ?? []).flatMap(ask => {
        if (!ask.agent_id || !ask.engine_session_id) return []
        const askedAt = Date.parse(ask.created_at)
        const next = [...ends, ...(asks ?? [])].filter(row => row.engine_session_id === ask.engine_session_id && Date.parse(row.created_at) > askedAt).map(row => Date.parse(row.created_at))
        const answeredAt = next.length ? Math.min(...next) : stillWaiting.has(ask.engine_session_id) ? null : askedAt
        return [{ id: ask.id, agentId: ask.agent_id, askedAt, answeredAt }]
    })
}
