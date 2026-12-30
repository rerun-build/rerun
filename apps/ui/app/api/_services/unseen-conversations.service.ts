import 'server-only'

import { actorFromContext, assertSessionInWorkspace } from '@/app/api/_auth/access'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { readNotificationPrefs } from '@/app/api/_services/notification-prefs.service'
import type { Database } from '@/app/api/database.types'
import { inboxShowsFinishedRuns } from '@/lib/notifications/routing'
import { createClient } from '@/supabase/server'
import { selectMany } from '@/supabase/supabase-helpers'

type SessionReadInsert = Database['public']['Tables']['session_reads']['Insert']

// What the caller has not opened: the runs finished in a conversation since they last did, and the
// conversations they marked unread by hand. Null when it could not be read.
export async function readUnseen(ctx: WorkspaceContext) {
    // `unseen_runs` answers for `auth.uid()`: it runs as the caller, not through the service role.
    const asCaller = await createClient()
    const [runs, marked, prefs] = await Promise.all([
        asCaller.rpc('unseen_runs', { p_workspace_id: ctx.workspace.id }),
        selectMany(ctx.supabase, 'session_reads', ['session_id'] as const, { user_id: ctx.userId, marked_unread_at: { notNull: true } }),
        readNotificationPrefs(ctx.userId, ctx.workspace.id).catch(() => null),
    ])
    if (runs.error || marked.error || !prefs) return null
    return { runs: runs.data ?? [], marked: marked.data ?? [], prefs }
}

// The conversations a list marks as not opened yet, as the web's do. Under « Only when I am needed » a
// finished run is not news, a mark still is. `ruleAgentId`: the coworker whose rule applies,
// `FOREMAN_AGENT_ID` for the Chief of Staff.
export async function unseenConversationIds(ctx: WorkspaceContext, ruleAgentId: string): Promise<ReadonlySet<string> | null> {
    const unseen = await readUnseen(ctx)
    if (!unseen) return null
    const counted = inboxShowsFinishedRuns(unseen.prefs, ruleAgentId) ? unseen.runs : []
    return new Set([...counted, ...unseen.marked].map(row => row.session_id))
}

// For the caller alone: anything that records a read of it erases the mark (`session_reads_stamp_seen_at`).
export async function markConversationUnread(ctx: WorkspaceContext, sessionId: string): Promise<void> {
    const session = await assertSessionInWorkspace(sessionId, actorFromContext(ctx))
    const { error } = await ctx.supabase
        .from('session_reads')
        .upsert<SessionReadInsert>({ session_id: session.id, user_id: ctx.userId, marked_unread_at: new Date().toISOString() }, { onConflict: 'session_id,user_id' })
    if (error) throw error
}
