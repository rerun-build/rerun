import { escapeMarkerAttribute, findOpeningTag, unescapeMarkerAttribute } from './marker-attribute.js'
import { z } from 'zod'
import { messagesChatSchema } from './mac-apps.js'
import { remoteJobStateSchema, type RemoteJobState } from './remote-computer.js'

// The ways a run starts without the user typing: a webhook, a routine, a guided install, the end of
// a job on a linked computer. Each one is a marker in the run's user message; every client draws a
// divider for it instead of a bubble.

export type TriggerPayload = {
    prompt: string
    slug: string
    method: string
    receivedAt: string
    query?: string
    contentType?: string
    bytes: number
    truncated: boolean
    body: string
    isJson: boolean
    // What called when it is not a web request: MESSAGES_TRIGGER_SOURCE.
    source?: string
}

// Mirrors buildTriggerMessage in apps/engine/src/triggers/message.ts: the block is appended at the
// very end of the run's first user message. Attribute values are always quoted and their inner
// quotes are already escaped, so a value carrying a `>` cannot end the tag early.
const TRIGGER_TAG = '<trigger_payload '
const TRIGGER_CLOSING_TAG = '</trigger_payload>'
const TRIGGER_ATTRIBUTE = /(?<![\w-])([\w-]+)="([^"]*)"/g

export function parseTriggerPayload(text: string): TriggerPayload | null {
    const trimmed = text.trimEnd()
    if (!trimmed.endsWith(TRIGGER_CLOSING_TAG)) return null
    const closing = trimmed.length - TRIGGER_CLOSING_TAG.length
    const tag = findOpeningTag(trimmed, TRIGGER_TAG, end => end < closing)
    if (!tag) return null

    const attributes = new Map<string, string>()
    for (const [, name, value] of tag.attributes.matchAll(TRIGGER_ATTRIBUTE)) {
        attributes.set(name, value.replaceAll('&quot;', '"'))
    }

    const slug = attributes.get('trigger')
    const method = attributes.get('method')
    if (!slug || !method) return null

    const raw = withoutEdgeLineBreaks(trimmed.slice(tag.end + 1, closing))
    const contentType = attributes.get('content-type')

    return {
        prompt: text.slice(0, tag.start).trim(),
        slug,
        method,
        receivedAt: attributes.get('received') ?? '',
        query: attributes.get('query') || undefined,
        contentType: contentType || undefined,
        bytes: Number(attributes.get('bytes') ?? 0) || 0,
        truncated: attributes.get('truncated') === 'true',
        body: raw === '(no payload)' ? '' : raw.replaceAll('<\\/trigger_payload>', '</trigger_payload>'),
        isJson: !!contentType?.includes('json'),
        source: attributes.get('source') || undefined,
    }
}

// The body of a run started by a message a linked Mac received: what the coworker reads, and what the
// chat draws as that message.
export const MESSAGES_TRIGGER_SOURCE = 'imessage'

const triggeringMessageSchema = z.object({
    computer: z.string(),
    conversation: messagesChatSchema,
    from: z.object({ handle: z.string(), name: z.string().optional() }),
    service: z.string(),
    text: z.string(),
    attachments: z.array(z.string()).default([]),
})
export type TriggeringMessage = z.infer<typeof triggeringMessageSchema>

export function parseTriggeringMessage(payload: TriggerPayload): TriggeringMessage | null {
    if (payload.source !== MESSAGES_TRIGGER_SOURCE) return null
    try {
        return triggeringMessageSchema.parse(JSON.parse(payload.body))
    } catch {
        return null
    }
}

// The block puts its body on lines of its own: one line break after the opening tag and one before the closing tag.
function withoutEdgeLineBreaks(body: string): string {
    const opened = body.startsWith('\n') ? body.slice(1) : body
    return opened.endsWith('\n') ? opened.slice(0, -1) : opened
}

export type ScheduledRun = { slug: string; name: string; prompt: string }

// Mirrors buildScheduledRunMessage in apps/engine/src/schedules/message.ts. The block is the entire
// message, so a user who merely quotes the tag is never mistaken for a scheduled run. A run fired
// by an engine older than the marker carries the bare prompt and stays an ordinary bubble.
const SCHEDULED_BLOCK = /^<scheduled_run schedule="([^"]*)" name="([^"]*)">\n?([\s\S]*?)\n?<\/scheduled_run>$/
const SCHEDULED_CLOSING_TAG = '</scheduled_run>'
const ESCAPED_SCHEDULED_CLOSING_TAG = '<\\/scheduled_run>'

function unescapeScheduledAttribute(value: string): string {
    return value.replaceAll('&quot;', '"').replaceAll('&amp;', '&')
}

export function parseScheduledRun(text: string): ScheduledRun | null {
    const match = SCHEDULED_BLOCK.exec(text.trim())
    if (!match) return null
    const slug = unescapeScheduledAttribute(match[1])
    return {
        slug,
        name: unescapeScheduledAttribute(match[2]) || slug,
        prompt: match[3].replaceAll(ESCAPED_SCHEDULED_CLOSING_TAG, SCHEDULED_CLOSING_TAG),
    }
}

export type InstallMessage = { agentName: string; guide: string }

// The guided install travels as the run's first user message: the agent reads its whole guide, and
// the chat draws a setup block instead of the guide as if the user had typed it. The block is the
// entire message, so a user who merely quotes the tag is never mistaken for an install.
const INSTALL_BLOCK = /^<agent_install agent="([^"]*)">\n?([\s\S]*?)\n?<\/agent_install>$/
const INSTALL_CLOSING_TAG = '</agent_install>'
const ESCAPED_INSTALL_CLOSING_TAG = '<\\/agent_install>'

export function parseInstallMessage(text: string): InstallMessage | null {
    const match = INSTALL_BLOCK.exec(text.trim())
    if (!match) return null
    return {
        agentName: match[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'),
        guide: match[2].replaceAll(ESCAPED_INSTALL_CLOSING_TAG, INSTALL_CLOSING_TAG),
    }
}

export type ForkedFrom = { sessionId: string; title: string }

// A thread forked from a message opens on this block, then the message copied as it was: the chat
// draws "Forked from" with a way back, and the model reads where what follows comes from. The block
// is the entire message, like a scheduled run's.
const FORKED_FROM_BLOCK = /^<forked_from thread="([^"]*)">\n?([\s\S]*?)\n?<\/forked_from>$/
const FORKED_FROM_CLOSING_TAG = '</forked_from>'
const ESCAPED_FORKED_FROM_CLOSING_TAG = '<\\/forked_from>'

export function buildForkedFromMessage({ sessionId, title }: ForkedFrom): string {
    const body = title.trim().replaceAll(FORKED_FROM_CLOSING_TAG, ESCAPED_FORKED_FROM_CLOSING_TAG)
    return `<forked_from thread="${escapeMarkerAttribute(sessionId)}">\n${body}\n${FORKED_FROM_CLOSING_TAG}`
}

export function parseForkedFrom(text: string): ForkedFrom | null {
    const match = FORKED_FROM_BLOCK.exec(text.trim())
    if (!match) return null
    return { sessionId: unescapeMarkerAttribute(match[1]), title: match[2].replaceAll(ESCAPED_FORKED_FROM_CLOSING_TAG, FORKED_FROM_CLOSING_TAG) }
}

export type JobEnd = { computer: string; jobId: string; state: RemoteJobState; label: string | null; report: string }

// The end of a job a coworker started on a linked computer wakes it in the conversation it started
// the job from. The message is the engine's, not the user's: every client draws a divider for it.
// The block is the entire message, like a scheduled run's.
const JOB_END_BLOCK = /^<job_end computer="([^"]*)" job="([^"]*)" state="([^"]*)"(?: label="([^"]*)")?>\n?([\s\S]*?)\n?<\/job_end>$/
const JOB_END_CLOSING_TAG = '</job_end>'
const ESCAPED_JOB_END_CLOSING_TAG = '<\\/job_end>'

export function buildJobEndMessage({ computer, jobId, state, label, report }: JobEnd): string {
    const labelAttribute = label ? ` label="${escapeMarkerAttribute(label)}"` : ''
    const body = report.trim().replaceAll(JOB_END_CLOSING_TAG, ESCAPED_JOB_END_CLOSING_TAG)
    return `<job_end computer="${escapeMarkerAttribute(computer)}" job="${escapeMarkerAttribute(jobId)}" state="${state}"${labelAttribute}>\n${body}\n${JOB_END_CLOSING_TAG}`
}

export function parseJobEnd(text: string): JobEnd | null {
    const match = JOB_END_BLOCK.exec(text.trim())
    if (!match) return null
    const state = remoteJobStateSchema.safeParse(match[3])
    if (!state.success) return null
    return {
        computer: unescapeMarkerAttribute(match[1]),
        jobId: unescapeMarkerAttribute(match[2]),
        state: state.data,
        label: match[4] ? unescapeMarkerAttribute(match[4]) : null,
        report: match[5].replaceAll(ESCAPED_JOB_END_CLOSING_TAG, JOB_END_CLOSING_TAG),
    }
}

const MEETING_WAKE_REASONS = ['heard', 'end'] as const
export type MeetingWakeReason = (typeof MEETING_WAKE_REASONS)[number]

export type MeetingWake = { meetingId: string; reason: MeetingWakeReason; report: string }

// A coworker in a video call is woken in the conversation it was sent from when someone speaks to it in
// the call, and once the call is over. The message is the engine's: the meeting card already tells the
// call, so no client draws it. The block is the entire message.
const MEETING_WAKE_BLOCK = /^<meeting_wake meeting="([^"]*)" reason="([^"]*)">\n?([\s\S]*?)\n?<\/meeting_wake>$/
const MEETING_WAKE_CLOSING_TAG = '</meeting_wake>'
const ESCAPED_MEETING_WAKE_CLOSING_TAG = '<\\/meeting_wake>'

export function buildMeetingWakeMessage({ meetingId, reason, report }: MeetingWake): string {
    const body = report.trim().replaceAll(MEETING_WAKE_CLOSING_TAG, ESCAPED_MEETING_WAKE_CLOSING_TAG)
    return `<meeting_wake meeting="${escapeMarkerAttribute(meetingId)}" reason="${reason}">\n${body}\n${MEETING_WAKE_CLOSING_TAG}`
}

export function parseMeetingWake(text: string): MeetingWake | null {
    const match = MEETING_WAKE_BLOCK.exec(text.trim())
    if (!match) return null
    const reason = (MEETING_WAKE_REASONS as readonly string[]).includes(match[2]) ? (match[2] as MeetingWakeReason) : null
    if (!reason) return null
    return { meetingId: unescapeMarkerAttribute(match[1]), reason, report: match[3].replaceAll(ESCAPED_MEETING_WAKE_CLOSING_TAG, MEETING_WAKE_CLOSING_TAG) }
}

export const CALL_END_STATES = ['failed', 'answered'] as const
export type CallEndState = (typeof CALL_END_STATES)[number]

export type CallEnd = { coworker: string; callSessionId: string; state: CallEndState; report: string }

// A coworker that sent another one a task without waiting is woken in the conversation it sent it
// from when that task fails, or once it ends after the person answered what it asked. The message is
// the engine's, not the user's: every client draws a divider for it. The block is the entire message.
const CALL_END_BLOCK = /^<call_end coworker="([^"]*)" call="([^"]*)" state="([^"]*)">\n?([\s\S]*?)\n?<\/call_end>$/
const CALL_END_CLOSING_TAG = '</call_end>'
const ESCAPED_CALL_END_CLOSING_TAG = '<\\/call_end>'

export function buildCallEndMessage({ coworker, callSessionId, state, report }: CallEnd): string {
    const body = report.trim().replaceAll(CALL_END_CLOSING_TAG, ESCAPED_CALL_END_CLOSING_TAG)
    return `<call_end coworker="${escapeMarkerAttribute(coworker)}" call="${escapeMarkerAttribute(callSessionId)}" state="${state}">\n${body}\n${CALL_END_CLOSING_TAG}`
}

export function parseCallEnd(text: string): CallEnd | null {
    const match = CALL_END_BLOCK.exec(text.trim())
    if (!match) return null
    const state = (CALL_END_STATES as readonly string[]).includes(match[3]) ? (match[3] as CallEndState) : null
    if (!state) return null
    return {
        coworker: unescapeMarkerAttribute(match[1]),
        callSessionId: unescapeMarkerAttribute(match[2]),
        state,
        report: match[4].replaceAll(ESCAPED_CALL_END_CLOSING_TAG, CALL_END_CLOSING_TAG),
    }
}

export type ThreadNote = { fromSessionId: string; text: string }

// A message a coworker posts in another of its conversations, when a person asks it to. The run it
// starts there needs a user message, so this one is: every client draws it as the coworker's own words,
// and nothing reads it as the person's. The block is the entire message.
const THREAD_NOTE_BLOCK = /^<thread_note from="([^"]*)">\n?([\s\S]*?)\n?<\/thread_note>$/
const THREAD_NOTE_CLOSING_TAG = '</thread_note>'
const ESCAPED_THREAD_NOTE_CLOSING_TAG = '<\\/thread_note>'

export function buildThreadNoteMessage({ fromSessionId, text }: ThreadNote): string {
    const body = text.trim().replaceAll(THREAD_NOTE_CLOSING_TAG, ESCAPED_THREAD_NOTE_CLOSING_TAG)
    return `<thread_note from="${escapeMarkerAttribute(fromSessionId)}">\n${body}\n${THREAD_NOTE_CLOSING_TAG}`
}

export function parseThreadNote(text: string): ThreadNote | null {
    const match = THREAD_NOTE_BLOCK.exec(text.trim())
    if (!match) return null
    return { fromSessionId: unescapeMarkerAttribute(match[1]), text: match[2].replaceAll(ESCAPED_THREAD_NOTE_CLOSING_TAG, THREAD_NOTE_CLOSING_TAG) }
}
