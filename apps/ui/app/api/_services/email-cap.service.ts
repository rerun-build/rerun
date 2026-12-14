import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'
import { DAILY_EMAIL_CAP, DAILY_EMAIL_WINDOW_MS } from '@/lib/notifications/incident-email'
import type { IncidentKind } from '@/lib/notifications/routing'
import { selectCount } from '@/supabase/supabase-helpers'

type DispatchInsert = Database['public']['Tables']['notification_email_dispatches']['Insert']

export type CappedEmail = { notificationId: string; workspaceId: number; kind: IncidentKind; key: string; userId: string; now: Date }

// A coworker that breaks is worth an email the first time only, and one such email a week per person:
// the app's inbox and the coworker's own screen show every later failure. Read from the dispatches
// rather than the incidents, which do not say what kind of thing broke.
const FAILURE_EMAIL_WINDOW_MS = 7 * 24 * 60 * 60_000

export async function failureAlreadyEmailed(supabase: SupabaseClient<Database>, { userId, agentId, now }: { userId: string; agentId: string; now: Date }): Promise<boolean> {
    const told = { user_id: userId, kind: 'error' as const, status: 'sent' as const }
    const [thisWeek, thisCoworker] = await Promise.all([
        selectCount(supabase, 'notification_email_dispatches', { ...told, created_at: { gte: new Date(now.getTime() - FAILURE_EMAIL_WINDOW_MS).toISOString() } }),
        selectCount(supabase, 'notification_email_dispatches', { ...told, source_key: { like: `${agentId.replace(/[\\%_]/g, '\\$&')}:%` } }),
    ])
    if (thisWeek.error || thisCoworker.error) throw new Error((thisWeek.error ?? thisCoworker.error)?.message)
    return (thisWeek.data ?? 0) > 0 || (thisCoworker.data ?? 0) > 0
}

export function attempted(send: () => Promise<boolean>): Promise<boolean> {
    return send().catch((err: unknown) => {
        console.error('[notification] failed to send the incident', err)
        return false
    })
}

// Recorded before it is counted, so two coworkers stopping at once cannot both take the last email of
// the day, and struck off again when it did not leave. The alerts a member set share the same cap.
export async function sendWithinCap(supabase: SupabaseClient<Database>, { notificationId, workspaceId, kind, key, userId, now }: CappedEmail, send: () => Promise<boolean>): Promise<boolean> {
    const { data: dispatch, error } = await supabase
        .from('notification_email_dispatches')
        .insert<DispatchInsert>({ notification_id: notificationId, user_id: userId, workspace_id: workspaceId, source_key: key, kind, status: 'sent' })
        .select('id')
        .single()
    if (error) throw new Error(error.message)

    const { data: count } = await selectCount(supabase, 'notification_email_dispatches', { user_id: userId, status: 'sent', created_at: { gte: new Date(now.getTime() - DAILY_EMAIL_WINDOW_MS).toISOString() } })
    const sent = (count ?? 0) <= DAILY_EMAIL_CAP && (await attempted(send))
    if (!sent) await supabase.from('notification_email_dispatches').delete().eq('id', dispatch.id)
    return sent
}
