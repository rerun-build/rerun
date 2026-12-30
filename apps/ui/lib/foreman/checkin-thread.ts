import 'server-only'

import { checkinPointsOf, FOREMAN_AGENT_ID, FOREMAN_DISPLAY_NAME } from '@rerun/contracts'

import { memberActor, visibleAgentIds } from '@/app/api/_auth/access'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { NotificationPayload } from '@/lib/engine/types'
import { pushNotification } from '@rerun/cloud/email'
import { coworkerRuleOf, normalizeNotificationPrefs } from '@/lib/notifications/prefs'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { ensureForemanAgentRow } from './agent-row'
import { openForemanRoutineThread } from './conversation'
import { sanitizeForemanName } from './name'
import { readMembersNotificationPrefs } from '@/app/api/_services/notification-prefs.service'

// The routine every check-in thread sits under, as the engine names a check-in (`CHECKIN_NAME`): its
// title is what it found, a new one each time.
export const CHECKIN_ROUTINE_NAME = 'Check-in'

// A check-in of the Chief of Staff that decided to speak, as the engine announces it: the session it
// ran in, opened as a thread of the member it is for. Every other session the engine opens on its
// own is one of its routines.
export function isCheckinAnnouncement(payload: Pick<NotificationPayload, 'event' | 'metadata'>): boolean {
    const checkin = payload.metadata?.checkin
    return payload.event === 'agent.session.created' && !!checkin && typeof checkin === 'object'
}

// The member the engine named, held to what they reach now: still a member, and one who sees the
// whole workspace. The thread is the session the check-in ran in, so its reader gets everything the
// run read, across every Box. Null leaves the thread to whoever reads the foreman's routines.
export async function checkinReaderOf(workspaceId: number, metadata: NotificationPayload['metadata']): Promise<string | null> {
    const memberId = typeof metadata?.memberId === 'string' ? metadata.memberId : null
    if (!memberId) return null
    const actor = await memberActor(workspaceId, memberId)
    if (!actor || actor.organizationStaff) return null
    return (await visibleAgentIds(actor)) === 'all' ? memberId : null
}

export async function foremanNameOf(workspaceId: number): Promise<string> {
    const { data } = await selectMaybeSingle(createServiceRoleClient(), 'workspace_onboarding', ['answers'] as const, { workspace_id: workspaceId })
    const answers = data?.answers as { foreman?: { name?: unknown } } | null
    return sanitizeForemanName(answers?.foreman?.name) ?? FOREMAN_DISPLAY_NAME
}

// Opens the thread waiting to be read, and tells its reader's phone, unless they muted the Chief of
// Staff or asked for nothing at all. Never thrown, like everything the engine's webhook does.
export async function openCheckinThread(workspaceId: number, payload: NotificationPayload): Promise<void> {
    if (!payload.sessionId) return
    const reader = await checkinReaderOf(workspaceId, payload.metadata).catch(() => null)
    const thread = await openForemanRoutineThread(workspaceId, payload.sessionId, payload.title ?? FOREMAN_DISPLAY_NAME, { userId: reader, status: 'awaiting_ack', routine: CHECKIN_ROUTINE_NAME })
    if (!thread) return
    try {
        const supabase = createServiceRoleClient()
        const members = await readMembersNotificationPrefs(supabase, workspaceId, [thread.userId])
        const prefs = normalizeNotificationPrefs(members[0]?.prefs)
        if (prefs.scope === 'nothing' || coworkerRuleOf(prefs, FOREMAN_AGENT_ID).mode === 'muted') return
        await pushNotification(supabase, {
            workspaceId,
            agentId: FOREMAN_AGENT_ID,
            agentName: await foremanNameOf(workspaceId),
            conversationId: thread.id,
            sourceKey: `checkin:${payload.sessionId}`,
            notification: { ...payload, kind: 'info' },
            recipients: { [thread.userId]: 'workspace' },
            members: [{ id: thread.userId, prefs }],
        })
    } catch (err) {
        console.error('[foreman] failed to push a check-in', err)
    }
}

// The points of a check-in thread of the caller, as the engine sent them with the end of its run: its
// card on top of « Needs you » lists them. Through the service role, as the notification may have
// reached nobody's inbox, once the thread is known to be the caller's own.
export async function readCheckinPoints(ctx: WorkspaceContext, sessionId: string): Promise<string[]> {
    const supabase = createServiceRoleClient()
    const agentId = await ensureForemanAgentRow(supabase, ctx.workspace.id)
    const { data: thread } = await selectMaybeSingle(supabase, 'sessions', ['engine_session_id'] as const, { id: sessionId, agent_id: agentId, owner_user_id: ctx.userId })
    if (!thread?.engine_session_id) return []
    const { data, error } = await selectMany(supabase, 'notifications', ['metadata'] as const, { workspace_id: ctx.workspace.id, engine_agent_id: FOREMAN_AGENT_ID, engine_session_id: thread.engine_session_id, event: 'agent.schedule.completed' }, { column: 'created_at', ascending: false }, 1)
    if (error) throw error
    return checkinPointsOf(data?.[0]?.metadata)
}
