import { z } from 'zod'
import { brainReaderPersonSchema } from './brain-access.js'
import { providerSchema } from './agent.js'
import { reasoningEffortSchema } from './reasoning-effort.js'
import { sessionSourceSchema } from './session.js'
import { foremanBriefSchema } from './foreman.js'
import { voiceCallSchema } from './voice-call.js'
import { usageSchema } from './token-usage.js'

// The engine has no notion of users: the hub names who typed a message and the engine keeps it as is.
// `timezone` is the IANA zone of the device they wrote from, what the Chief of Staff reads the hour
// of their day in. An engine that predates it drops it.
export const messageAuthorSchema = z.object({
    id: z.string().min(1).max(64),
    name: z.string().min(1).max(80).optional(),
    timezone: z.string().min(1).max(64).optional(),
    // Set when the Chief of Staff sent the message in this person's name, answering a card they were
    // owed. An engine that predates it drops it, and the message reads as theirs.
    via: z.enum(['foreman']).optional(),
})

// How an app with no cookie (the mobile app) tells the hub the time zone of the device.
export const TIME_ZONE_HEADER = 'x-rerun-time-zone'

// An IANA zone as the browser or the app sent it, or nothing: a zone Intl cannot read is dropped.
export function validTimeZone(value: string | null | undefined): string | undefined {
    if (!value) return undefined
    try {
        new Intl.DateTimeFormat('en', { timeZone: value })
        return value
    } catch {
        return undefined
    }
}
export type MessageAuthor = z.infer<typeof messageAuthorSchema>

export const chatRequestSchema = z.object({
    sessionId: z.string().optional(),
    message: z.string().min(1),
    connectionId: z.string().optional(),
    provider: providerSchema.optional(),
    model: z.string().optional(),
    // The effort picked for this conversation. Absent, the run takes the agent's own when it runs
    // the agent's model; null asks for the provider's default.
    effort: reasoningEffortSchema.nullable().optional(),
    source: sessionSourceSchema.optional(),
    // A turn of a voice call. An engine that predates it drops it, and the turn runs the usual way.
    call: voiceCallSchema.optional(),
    // Read only when the target is the foreman; any other agent ignores it.
    foreman: foremanBriefSchema.optional(),
    author: messageAuthorSchema.optional(),
    // The engine ids of the coworkers the author reaches. Sent for a member kept out of some Box: the
    // engine knows no Box, so `call_agent` would otherwise offer them every coworker on the machine.
    // Absent, every coworker can be called.
    callableAgentIds: z.array(z.string().min(1).max(64)).max(5000).optional(),
    // What the role of the person behind the run holds, sent beside `callableAgentIds`: the engine leaves
    // out its own tools that ask for one the role lacks (ENGINE_TOOL_PERMISSIONS), on this run and on every
    // coworker it calls. Absent, nobody is behind the run and nothing more is left out.
    permissions: z.array(z.string().min(1).max(64)).max(200).optional(),
    // Who that person is for the pages of the Brain (brain-access.ts): the coworker of the run, and every
    // coworker it calls, only uses a page both it and the person read. Absent, the coworker's own reach.
    brainReader: brainReaderPersonSchema.optional(),
    // Signed by the hub for that person: the run hands it back on its calls to the hub, and passes it to
    // every coworker it calls, so the hub acts as them. The foreman's turn also carries it in its brief,
    // for an engine that predates this field.
    hubToken: z.string().min(1).max(2048).optional(),
    // The message starts the agent's guided setup. Only read on a new conversation: the engine
    // answers 409 `install_in_flight` with the conversation already running it, if there is one.
    install: z.boolean().optional(),
    // The language the user reads the app in, sent with an install: its guide is the publisher's
    // words, so the coworker has nothing the user wrote to tell it from.
    userLanguage: z.string().optional(),
    // Set by a hub with a team at the other end (Rerun Cloud): only then may the coworker draft a
    // feature request or a bug report for it. An engine that predates it drops it; a hub that predates
    // it never offers the card.
    teamRequests: z.boolean().optional(),
    // The app the person writes from can share their phone's health data: only then does
    // request_health_data show its card. An engine that predates it drops it.
    healthCard: z.boolean().optional(),
    // The people of this workspace may use its coworkers but not open them (an organization's "use
    // only" workspace): the coworker keeps its instructions, skills and memory to itself. An engine
    // that predates it drops it.
    privateSetup: z.boolean().optional(),
    // The id of a message of this conversation: it and everything after it are removed before the
    // run, so `message` takes its place (an edited message, a reply asked again). An engine without
    // ENGINE_CAPABILITY_MESSAGE_EDIT drops it and only appends.
    replaceFrom: z.string().min(1).max(64).optional(),
    // The conversation is the coworker's General, shared by every member: a coworker it calls from
    // there opens a thread of its own each time (RER-1645). An engine that predates it drops it.
    general: z.boolean().optional(),
})


export const runResultSchema = z.object({
    sessionId: z.string(),
    text: z.string(),
    usage: usageSchema.optional(),
})
export type RunResult = z.infer<typeof runResultSchema>
