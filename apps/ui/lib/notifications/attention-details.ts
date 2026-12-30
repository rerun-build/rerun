import { HELD_ALERT_FLAG } from '@rerun/contracts'

import type { Json } from '@/app/api/database.types'
import { chatErrorTitle, classifyChatError, stripErrorPrefix, type ChatErrorCopy } from '@/lib/chat-error'
import { MEMBER_MENTIONED_EVENT } from '@/lib/notifications/mention'
import { recipientReason, type NotificationReason } from '@/lib/notifications/routing'

export type AttentionDetail = { engineSessionId: string | null; title: string; message: string | null; updatedAt: string | null; reason: NotificationReason | 'legacy' | null; held: boolean }

export type AttentionSessionRow = { id: string; agent_id: string; engine_session_id: string | null; title: string; updated_at: string }

export type AttentionNotificationRow = { agent_id: string | null; engine_session_id: string | null; kind: string; message: string; metadata: Json | null; recipients: Json | null }

export const ATTENTION_NOTIFICATION_COLUMNS = ['agent_id', 'engine_session_id', 'kind', 'message', 'metadata', 'recipients'] as const

// A cron that called notify_user ends with a "Schedule … completed" a few seconds later: a finished run
// never says what waits on the user, and taking it would bury the heads-up under the same line every time.
// A teammate's mention is not the coworker's word either.
export function attentionNotificationsFilter(sessions: AttentionSessionRow[]) {
    const engineSessionIds = sessions.flatMap(s => (s.engine_session_id ? [s.engine_session_id] : []))
    const agentIds = [...new Set(sessions.map(s => s.agent_id))]
    return engineSessionIds.length ? { agent_id: { in: agentIds }, engine_session_id: { in: engineSessionIds }, kind: { neq: 'done' as const }, event: { neq: MEMBER_MENTIONED_EVENT } } : null
}

/**
 * The session row has no room for what the agent is waiting on: that text is the message of the notification which
 * flipped the status, and it only links back through the agent and the engine session id. `notifications` comes newest first.
 */
export function attentionDetailsOf(sessions: AttentionSessionRow[], notifications: AttentionNotificationRow[], userId: string | null | undefined, tErrors: ChatErrorCopy): Record<string, AttentionDetail> {
    const latest = new Map<string, Pick<AttentionDetail, 'reason' | 'held'> & { message: string }>()
    for (const n of notifications) {
        const key = `${n.agent_id}:${n.engine_session_id}`
        if (!latest.has(key)) latest.set(key, { message: n.kind === 'error' ? errorHeadline(n, tErrors) : n.message, reason: recipientReason(n.recipients, userId), held: isHeldAlert(n.metadata) })
    }

    return Object.fromEntries(
        sessions.map(s => {
            const found = latest.get(`${s.agent_id}:${s.engine_session_id}`)
            return [s.id, { engineSessionId: s.engine_session_id, title: s.title, message: found?.message.trim() || null, updatedAt: s.updated_at, reason: found ? found.reason : 'legacy', held: found?.held ?? false }]
        })
    )
}

function isHeldAlert(metadata: Json | null): boolean {
    return (metadata as { [HELD_ALERT_FLAG]?: unknown } | null)?.[HELD_ALERT_FLAG] === true
}

// Whether the last thing a conversation asked for is to spend credits, by the tool its notification names.
export function waitsOnSpend(session: AttentionSessionRow, notifications: AttentionNotificationRow[]): boolean {
    const latest = notifications.find(n => n.agent_id === session.agent_id && n.engine_session_id === session.engine_session_id)
    return (latest?.metadata as { toolName?: unknown } | null | undefined)?.toolName === 'request_spend'
}

// The message of a failed run is `Schedule "<name>" failed: <provider error>`: every error row would open on the
// same words. The row says what went wrong instead, in the chat's own words when it has some.
export function errorHeadline(notification: { message: string; metadata: Json | null }, tErrors: ChatErrorCopy): string {
    const error = errorMessageOf(notification)
    return chatErrorTitle(classifyChatError(error), error, tErrors) ?? stripErrorPrefix(error)
}

// The provider's own error, which the chat's notices classify, rather than the line the notification opens on.
export function errorMessageOf(notification: { message: string; metadata: Json | null }): string {
    const metadata = notification.metadata as { error?: unknown } | null
    return typeof metadata?.error === 'string' ? metadata.error : notification.message
}
