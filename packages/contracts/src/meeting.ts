import { z } from 'zod'

import { MACHINE_SIZES } from './machine.js'

// A coworker in a video call, as a participant: the engine runs the bot that sits in the call (rerun-meet)
// and keeps the meeting, and the chat draws it as one card that follows the call live.

const MEETING_PROVIDERS = ['meet', 'zoom', 'teams'] as const
export const meetingProviderSchema = z.enum(MEETING_PROVIDERS)
export type MeetingProvider = z.infer<typeof meetingProviderSchema>

// The calls a coworker can sit in today, in the order the app and the site name them.
export const JOINABLE_MEETING_PROVIDERS: readonly MeetingProvider[] = ['meet', 'teams', 'zoom']

const MEETING_STATES = ['joining', 'waiting', 'live', 'ended', 'failed'] as const
export const meetingStateSchema = z.enum(MEETING_STATES)
export type MeetingState = z.infer<typeof meetingStateSchema>

// For a call planned for later, when its time came: `cancelled`, its machine no longer runs calls;
// `busy`, the coworker was in another call.
const MEETING_FAILURES = ['invalidLink', 'denied', 'removed', 'unavailable', 'cancelled', 'busy'] as const
export const meetingFailureSchema = z.enum(MEETING_FAILURES).catch('unavailable')
export type MeetingFailure = z.infer<typeof meetingFailureSchema>

const MEETING_EVENT_KINDS = ['joined', 'waiting', 'admitted', 'posted', 'left', 'recapSent', 'failed'] as const
const meetingEventKindSchema = z.enum(MEETING_EVENT_KINDS)
export type MeetingEventKind = z.infer<typeof meetingEventKindSchema>

export const meetingEventSchema = z.object({ at: z.string(), kind: meetingEventKindSchema, text: z.string().optional() })
export type MeetingEvent = z.infer<typeof meetingEventSchema>

export const meetingRecapSchema = z.object({ summary: z.string(), actions: z.array(z.string()) })
export type MeetingRecap = z.infer<typeof meetingRecapSchema>

export const meetingSchema = z.object({
    id: z.string(),
    agentId: z.string(),
    provider: meetingProviderSchema,
    title: z.string(),
    url: z.string(),
    state: meetingStateSchema,
    // How long the call lasted, once it ended.
    elapsedMs: z.number().optional(),
    events: z.array(meetingEventSchema),
    failure: meetingFailureSchema.optional(),
    recap: meetingRecapSchema.optional(),
})
export type Meeting = z.infer<typeof meetingSchema>

export const isMeetingOngoing = (state: MeetingState): boolean => state !== 'ended' && state !== 'failed'

// The summary comes a minute or two after the call: past this, the card stops waiting for it.
const RECAP_WAIT_MS = 15 * 60_000

// A call the chat card stops reading: failed, over with its summary written, left before the coworker
// was ever in it (no summary follows), or over long enough ago that no summary will come.
export function isMeetingSettled(meeting: Meeting, now: number = Date.now()): boolean {
    if (meeting.state === 'failed') return true
    if (meeting.state !== 'ended') return false
    if (meeting.recap !== undefined || meeting.elapsedMs === undefined) return true
    const left = meeting.events.filter(event => event.kind === 'left')
    const endedAt = left.length ? Date.parse(left[left.length - 1].at) : Number.NaN
    return Number.isNaN(endedAt) || now - endedAt > RECAP_WAIT_MS
}

export const MEETING_PROVIDER_NAMES: Record<MeetingProvider, string> = { meet: 'Google Meet', zoom: 'Zoom', teams: 'Microsoft Teams' }

export type MeetingStepTone = 'muted' | 'attention' | 'destructive' | 'live'

// The dot of a step of the card; `current` is the last step of a call still going on.
export function meetingStepTone(kind: MeetingEventKind, current: boolean): MeetingStepTone {
    if (kind === 'failed') return 'destructive'
    if (current && kind === 'waiting') return 'attention'
    if (current) return 'live'
    return 'muted'
}

const VIDEO_HOSTS: Record<MeetingProvider, RegExp> = {
    meet: /^meet\.google\.com$/,
    zoom: /(^|\.)zoom\.us$|(^|\.)zoomgov\.com$/,
    teams: /^teams\.microsoft\.com$|^teams\.live\.com$|(^|\.)teams\.microsoft\.us$/,
}

// The bot opens a Zoom call from its number only: a personal room (`/my/…`) or another page of zoom.us is no call.
const ZOOM_MEETING_PATH = /\/(?:j|wc(?:\/join)?)\/\d+/

// The provider of a call link, or null for a link that opens no call a coworker can join.
export function meetingProviderOf(url: string): MeetingProvider | null {
    let parsed: URL
    try {
        parsed = new URL(url)
    } catch {
        return null
    }
    if (parsed.protocol !== 'https:') return null
    const host = parsed.hostname.toLowerCase()
    const provider = MEETING_PROVIDERS.find(candidate => VIDEO_HOSTS[candidate].test(host)) ?? null
    if (provider === 'zoom' && !ZOOM_MEETING_PATH.test(parsed.pathname)) return null
    return provider
}

// How many calls the workspace's machine may sit in at once, all its coworkers together. `null`: no
// limit (a self-hosted install). Rerun Cloud gives none to a Small machine.
export const meetingSlotsSchema = z.object({ slots: z.number().int().nonnegative().nullable() })
export type MeetingSlots = z.infer<typeof meetingSlotsSchema>

// The smallest machine that runs calls, named on the card a Small machine answers with.
export const MEETING_MACHINE_SIZE = 'medium' as const

// Leave and Try again, from the card of a call on the phone.
export const meetingActionSchema = z.object({ action: z.enum(['leave', 'retry']) })
export type MeetingAction = z.infer<typeof meetingActionSchema>

// The tool that sends a coworker into a call: its output names the meeting the chat card follows.
export const JOIN_MEETING_TOOL = 'join_meeting'

// `joinAt`: a call joined later, at that time.
export type StartedMeeting = { meetingId: string; agentId: string; provider: MeetingProvider; title: string; url: string; joinAt?: string }

// What `join_meeting` answers on a machine too small for calls: the card offers the bigger one.
export const meetingNeedsMachineSchema = z.object({ requiredSize: z.enum(MACHINE_SIZES) })
export type MeetingNeedsMachine = z.infer<typeof meetingNeedsMachineSchema>

// A call planned for later that the bot has not set out for yet: the card reads it rarely.
export const isMeetingPlanned = (started: StartedMeeting, meeting: Meeting, now: number = Date.now()): boolean => meeting.state === 'joining' && meeting.events.length === 0 && started.joinAt !== undefined && Date.parse(started.joinAt) > now

// What the card shows of a call before its first read.
export const meetingOfStarted = (started: StartedMeeting): Meeting => ({ id: started.meetingId, agentId: started.agentId, provider: started.provider, title: started.title, url: started.url, state: 'joining', events: [] })
