import type { MessageReaction, UsageSeed } from '@rerun/contracts'

import type { GeneralSession } from '@/app/api/_services/chat.service'
import type { HistoryMessage } from '@/lib/chat/engine-history'
import type { EngineSkillProposal } from '@/lib/engine/types'

// A stretch of a conversation, from a message of the user on. `olderCursor` is the id of its first
// message while older ones are left to read (`/api/sessions/:id/messages?before=`), null once the
// conversation starts on it. `reactions`: every reaction of the conversation by message id, when the
// machine keeps them.
export type TranscriptPage = { messages: HistoryMessage[]; olderCursor: string | null; reactions?: Record<string, MessageReaction[]> }

// What a conversation on screen reads again once a run moved it: `from` the message asked for, or the
// last turns when that message is gone (`from: null`), which then replace the whole conversation.
// `usage`: the conversation's as it stands when the tail was read, null when its runs could not be read.
export type TranscriptTail = TranscriptPage & { from: string | null; usage?: UsageSeed | null }

// What a reopened conversation needs in one read: its last turns, context gauge, why the last run
// failed, the run to attach to, and the skill proposals still waiting.
export type SessionSnapshot = TranscriptPage & {
    usage: UsageSeed | null
    lastError: string | null
    activeRunId: string | null
    proposals: EngineSkillProposal[]
    // The conversation could not be read: no message here says nothing about what it holds.
    unread?: true
}

export const EMPTY_SESSION_SNAPSHOT: SessionSnapshot = { messages: [], olderCursor: null, usage: null, lastError: null, activeRunId: null, proposals: [] }
export const UNREAD_SESSION_SNAPSHOT: SessionSnapshot = { ...EMPTY_SESSION_SNAPSHOT, unread: true }

// Both reads below go to a route rather than a server action. Actions from one page run one after
// the other, so the transcript used to wait behind everything the panel mounts with it; a fetch
// leaves at once, alongside them.

export async function fetchSessionSnapshot(sessionId: string): Promise<SessionSnapshot> {
    const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/snapshot`, { cache: 'no-store' })
    return res.ok ? ((await res.json()) as SessionSnapshot) : UNREAD_SESSION_SNAPSHOT
}

// The query of a tail read: `from` always (empty when the chat holds no message of the engine), `turns`
// only then.
export function tailQuery(from: string | null, turns?: number): string {
    return new URLSearchParams({ from: from ?? '', ...(turns !== undefined && { turns: String(turns) }) }).toString()
}

// What the conversation added after `from`, the last message of the user the chat holds; when it holds
// none, its last `turns` turns. Null when the read failed: the chat keeps what it shows.
export async function fetchSessionTail(sessionId: string, from: string | null, turns?: number, signal?: AbortSignal): Promise<TranscriptTail | null> {
    const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/transcript?${tailQuery(from, turns)}`, { cache: 'no-store', signal })
    return res.ok ? ((await res.json()) as TranscriptTail) : null
}

// The turns before `before`, the first message the chat holds. Throws when the read failed, so the
// chat can offer to try again.
export async function fetchSessionPage(sessionId: string, before: string): Promise<TranscriptPage> {
    const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/messages?before=${encodeURIComponent(before)}`, { cache: 'no-store' })
    if (!res.ok) throw new Error(`older messages: ${res.status}`)
    return (await res.json()) as TranscriptPage
}

// The coworker's General, null until someone has spoken in it or once it is out of reach. Throws when the read failed.
export async function fetchGeneralSession(agentId: string): Promise<GeneralSession | null> {
    const res = await fetch(`/api/agents/${encodeURIComponent(agentId)}/general`, { cache: 'no-store' })
    if (res.status === 401 || res.status === 404) return null
    if (!res.ok) throw new Error(`general: ${res.status}`)
    return ((await res.json()) as { general: GeneralSession | null }).general
}
