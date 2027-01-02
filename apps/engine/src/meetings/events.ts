import type { MeetingFailure, MeetingState } from '@rerun/contracts'
import { z } from 'zod'

// What rerun-meet writes on its stdout, one JSON object per line. Its states and reasons are Vexa's
// (lifecycle.v1): `status` and `reason` are read loosely so a newer bot never breaks an older engine.
const at = z.string().catch(() => new Date().toISOString())

export const meetBotEventSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('state'), at, status: z.string(), reason: z.string().optional().catch(undefined), detail: z.string().optional().catch(undefined) }),
    z.object({ type: z.literal('transcript'), at, speaker: z.string().catch('Someone'), text: z.string(), completed: z.boolean().catch(false) }),
    z.object({ type: z.literal('chat'), at, from: z.string().catch('Someone'), text: z.string() }),
    z.object({ type: z.literal('chat_sent'), at, posted: z.boolean(), reason: z.string().optional().catch(undefined) }),
    z.object({ type: z.literal('retract'), at }),
])
export type MeetBotEvent = z.infer<typeof meetBotEventSchema>

// One thing that happened in the call, as the meeting keeps it.
export type MeetingUpdate =
    | { kind: 'state'; at: string; state: MeetingState; failure?: MeetingFailure }
    | { kind: 'chat'; at: string; from: string; text: string }
    | { kind: 'transcript'; at: string; speaker: string; text: string }

const DENIED = new Set(['awaiting_admission_rejected', 'awaiting_admission_timeout'])

// Google turned the guest away by itself: the host never saw a request. The bot gives it the reason of a
// host's refusal, only its detail tells them apart.
const REFUSED_BY_GOOGLE = 'google_meet_join_refused'

// Null for what changes nothing in the meeting: a draft of a sentence still being said, a withdrawn
// draft, the outcome of a chat line, or a state the card does not show.
export function updateOf(event: MeetBotEvent): MeetingUpdate | null {
    switch (event.type) {
        case 'transcript':
            return event.completed && event.text.trim() ? { kind: 'transcript', at: event.at, speaker: event.speaker, text: event.text.trim() } : null
        case 'chat':
            return { kind: 'chat', at: event.at, from: event.from, text: event.text }
        case 'state':
            return stateOf(event)
        default:
            return null
    }
}

function stateOf(event: Extract<MeetBotEvent, { type: 'state' }>): MeetingUpdate | null {
    const base = { kind: 'state' as const, at: event.at }
    if (event.status === 'awaiting_admission') return { ...base, state: 'waiting' }
    if (event.status === 'active') return { ...base, state: 'live' }
    if (event.reason === 'evicted') return { ...base, state: 'failed', failure: 'removed' }
    if (event.detail?.startsWith(REFUSED_BY_GOOGLE)) return { ...base, state: 'failed', failure: 'unavailable' }
    if (event.reason && DENIED.has(event.reason)) return { ...base, state: 'failed', failure: 'denied' }
    // Asked to leave, wherever it stood: the waiting room included.
    if (event.reason === 'stopped') return { ...base, state: 'ended' }
    if (event.status === 'completed') return { ...base, state: 'ended' }
    if (event.status === 'failed') return { ...base, state: 'failed', failure: 'unavailable' }
    return null
}
