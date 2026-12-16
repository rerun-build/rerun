import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'
import { DAILY_EMAIL_CAP, DAILY_EMAIL_WINDOW_MS } from '@/lib/notifications/incident-email'
import type { IncidentKind } from '@/lib/notifications/routing'
import { selectCount, selectMany } from '@/supabase/supabase-helpers'

type DispatchInsert = Database['public']['Tables']['notification_email_dispatches']['Insert']

export type CappedEmail = {
    notificationId: string
    workspaceId: number
    kind: IncidentKind
    key: string
    userId: string
    now: Date
    // A coworker's failure: emailed only if it is the first this person hears of it (failureAlreadyEmailed).
    failureOf?: string
}

// The emails of the alerts a member set: their own rule, which the first-failure rule leaves alone.
export const RUN_ALERT_KEY_PREFIX = 'run-alert:'

// A coworker that breaks is worth an email the first time only, and one such email a week per person
// and workspace: the app's inbox and the coworker's own screen show every later failure. Read from the
// dispatches rather than the incidents, which do not say what kind of thing broke. Given the dispatch
// this email just took, only those that went out before it count: two failures landing together let
// the first one through.
const FAILURE_EMAIL_WINDOW_MS = 7 * 24 * 60 * 60_000

type FailureCheck = { userId: string; workspaceId: number; agentId: string; now: Date; dispatch?: { id: string; createdAt: string } }

export async function failureAlreadyEmailed(supabase: SupabaseClient<Database>, { userId, workspaceId, agentId, now, dispatch }: FailureCheck): Promise<boolean> {
    const told = { user_id: userId, workspace_id: workspaceId, kind: 'error' as const, status: 'sent' as const }
    const columns = ['id', 'created_at', 'source_key'] as const
    const [thisWeek, thisCoworker] = await Promise.all([
        selectMany(supabase, 'notification_email_dispatches', columns, { ...told, created_at: { gte: new Date(now.getTime() - FAILURE_EMAIL_WINDOW_MS).toISOString() } }),
        selectMany(supabase, 'notification_email_dispatches', columns, { ...told, source_key: { like: `${agentId.replace(/[\\%_]/g, '\\$&')}:%` } }),
    ])
    if (thisWeek.error || thisCoworker.error) throw new Error((thisWeek.error ?? thisCoworker.error)?.message)
    const earlier = (row: { id: string; created_at: string }) => !dispatch || (row.id !== dispatch.id && row.created_at < dispatch.createdAt)
    return (thisWeek.data ?? []).some(row => !row.source_key.startsWith(RUN_ALERT_KEY_PREFIX) && earlier(row)) || (thisCoworker.data ?? []).some(earlier)
}

export function attempted(send: () => Promise<boolean>): Promise<boolean> {
    return send().catch((err: unknown) => {
        console.error('[notification] failed to send the incident', err)
        return false
    })
}

// Recorded before it is counted, so two coworkers stopping at once cannot both take the last email of
// the day, nor two failures both be the first, and struck off again when it did not leave. The alerts
// a member set share the same cap.
export async function sendWithinCap(supabase: SupabaseClient<Database>, { notificationId, workspaceId, kind, key, userId, now, failureOf }: CappedEmail, send: () => Promise<boolean>): Promise<boolean> {
    const { data: dispatch, error } = await supabase
        .from('notification_email_dispatches')
        .insert<DispatchInsert>({ notification_id: notificationId, user_id: userId, workspace_id: workspaceId, source_key: key, kind, status: 'sent' })
        .select('id, created_at')
        .single()
    if (error) throw new Error(error.message)

    const { data: count } = await selectCount(supabase, 'notification_email_dispatches', { user_id: userId, status: 'sent', created_at: { gte: new Date(now.getTime() - DAILY_EMAIL_WINDOW_MS).toISOString() } })
    const told = failureOf ? await failureAlreadyEmailed(supabase, { userId, workspaceId, agentId: failureOf, now, dispatch: { id: dispatch.id, createdAt: dispatch.created_at } }) : false
    const sent = !told && (count ?? 0) <= DAILY_EMAIL_CAP && (await attempted(send))
    if (!sent) await supabase.from('notification_email_dispatches').delete().eq('id', dispatch.id)
    return sent
}
