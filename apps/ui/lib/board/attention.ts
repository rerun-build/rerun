import { ATTENTION_STATUSES as ATTENTION_STATUS_LIST } from '@rerun/contracts'
import type { SessionEntry, SessionStatus } from '@/lib/board/types'

export { ATTENTION_STATUS_META as STATUS_META } from '@rerun/ui/inbox'

export const ATTENTION_STATUSES = new Set<SessionStatus>(ATTENTION_STATUS_LIST)

// For setting aside the conversations in error alone, once the error has been seen or cleared.
export const ERROR_STATUS = new Set<SessionStatus>(['error'])

// The same for a heads-up, read once its conversation is in front of the person.
export const ALERT_STATUS = new Set<SessionStatus>(['awaiting_ack'])

// What an agent's "To handle" tab shows, counted for all agents at once. An agent with nothing pending
// is absent from the map rather than set to 0: callers read `?? 0`.
export function attentionCountByAgent(sessions: SessionEntry[]): Record<string, number> {
    const counts: Record<string, number> = {}
    for (const s of sessions) {
        if (!ATTENTION_STATUSES.has(s.status)) continue
        counts[s.agentId] = (counts[s.agentId] ?? 0) + 1
    }
    return counts
}
