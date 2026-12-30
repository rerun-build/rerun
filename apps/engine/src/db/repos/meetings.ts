import { meetingEventSchema, meetingFailureSchema, meetingProviderSchema, meetingRecapSchema, meetingStateSchema, type Meeting, type MeetingEvent, type MeetingFailure, type MeetingProvider, type MeetingRecap, type MeetingState } from '@rerun/contracts'
import { z } from 'zod'
import { getSystemDb } from '../systemDb.js'

export type MeetingRow = {
    id: string
    agentId: string
    sessionId: string
    botId: string | null
    provider: MeetingProvider
    title: string
    url: string
    state: MeetingState
    failure: MeetingFailure | null
    events: MeetingEvent[]
    recap: MeetingRecap | null
    transcriptPath: string | null
    startedAt: string
    liveAt: string | null
    endedAt: string | null
    endWokeAt: string | null
    joinAt: string | null
    // What the coworker writes in the call chat once let in: that it is an AI assistant taking notes.
    intro: string | null
    // Who the coworker worked for when it was sent into the call: its wakes work for them.
    personId: string | null
}

function json<T>(raw: unknown, schema: z.ZodType<T>, fallback: T): T {
    if (typeof raw !== 'string') return fallback
    try {
        const parsed = schema.safeParse(JSON.parse(raw))
        return parsed.success ? parsed.data : fallback
    } catch {
        return fallback
    }
}

const nullable = (value: unknown): string | null => (typeof value === 'string' ? value : null)

const rowOf = (agentId: string, row: Record<string, unknown>): MeetingRow => ({
    id: String(row.id),
    agentId,
    sessionId: String(row.session_id),
    botId: nullable(row.bot_id),
    provider: meetingProviderSchema.catch('meet').parse(row.provider),
    title: String(row.title),
    url: String(row.url),
    state: meetingStateSchema.catch('failed').parse(row.state),
    failure: meetingFailureSchema.nullable().catch(null).parse(row.failure ?? null),
    // An event a newer engine wrote and this one cannot read is left out, not the whole meeting.
    events: json(row.events_json, z.array(z.unknown()), []).flatMap(event => {
        const parsed = meetingEventSchema.safeParse(event)
        return parsed.success ? [parsed.data] : []
    }),
    recap: json<MeetingRecap | null>(row.recap_json, meetingRecapSchema.nullable(), null),
    transcriptPath: nullable(row.transcript_path),
    startedAt: String(row.started_at),
    liveAt: nullable(row.live_at),
    endedAt: nullable(row.ended_at),
    endWokeAt: nullable(row.end_woke_at),
    joinAt: nullable(row.join_at),
    intro: nullable(row.intro),
    personId: nullable(row.person_id),
})

// The meeting as the chat card draws it.
export function meetingView(row: MeetingRow): Meeting {
    const elapsedMs = row.state === 'ended' && row.liveAt && row.endedAt ? Math.max(0, Date.parse(row.endedAt) - Date.parse(row.liveAt)) : undefined
    return {
        id: row.id,
        agentId: row.agentId,
        provider: row.provider,
        title: row.title,
        url: row.url,
        state: row.state,
        ...(elapsedMs !== undefined ? { elapsedMs } : {}),
        events: row.events,
        ...(row.failure ? { failure: row.failure } : {}),
        ...(row.recap ? { recap: row.recap } : {}),
    }
}

export async function insertMeeting(row: Omit<MeetingRow, 'botId' | 'failure' | 'events' | 'recap' | 'liveAt' | 'endedAt' | 'endWokeAt'>): Promise<void> {
    const { client } = await getSystemDb(row.agentId)
    await client.execute({
        sql: 'INSERT INTO meetings (id, session_id, provider, title, url, state, transcript_path, started_at, join_at, intro, person_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        args: [row.id, row.sessionId, row.provider, row.title, row.url, row.state, row.transcriptPath, row.startedAt, row.joinAt, row.intro, row.personId],
    })
}

export async function deleteMeeting(agentId: string, meetingId: string): Promise<void> {
    const { client } = await getSystemDb(agentId)
    await client.execute({ sql: 'DELETE FROM meetings WHERE id = ?', args: [meetingId] })
}

export async function getMeeting(agentId: string, meetingId: string): Promise<MeetingRow | null> {
    const { client } = await getSystemDb(agentId)
    const result = await client.execute({ sql: 'SELECT * FROM meetings WHERE id = ?', args: [meetingId] })
    return result.rows[0] ? rowOf(agentId, result.rows[0] as unknown as Record<string, unknown>) : null
}

export async function ongoingMeetings(agentId: string): Promise<MeetingRow[]> {
    const { client } = await getSystemDb(agentId)
    const result = await client.execute("SELECT * FROM meetings WHERE state IN ('joining', 'waiting', 'live') ORDER BY started_at DESC")
    return result.rows.map(row => rowOf(agentId, row as unknown as Record<string, unknown>))
}

export type MeetingPatch = Partial<Pick<MeetingRow, 'botId' | 'state' | 'failure' | 'events' | 'recap' | 'liveAt' | 'endedAt' | 'endWokeAt' | 'joinAt'>>

const COLUMNS: Record<keyof MeetingPatch, string> = { botId: 'bot_id', state: 'state', failure: 'failure', events: 'events_json', recap: 'recap_json', liveAt: 'live_at', endedAt: 'ended_at', endWokeAt: 'end_woke_at', joinAt: 'join_at' }

export async function patchMeeting(agentId: string, meetingId: string, patch: MeetingPatch): Promise<void> {
    const entries = (Object.keys(patch) as (keyof MeetingPatch)[]).filter(key => patch[key] !== undefined)
    if (entries.length === 0) return
    const { client } = await getSystemDb(agentId)
    const value = (key: keyof MeetingPatch) => (key === 'events' || key === 'recap' ? (patch[key] === null ? null : JSON.stringify(patch[key])) : (patch[key] as string | null))
    await client.execute({ sql: `UPDATE meetings SET ${entries.map(key => `${COLUMNS[key]} = ?`).join(', ')} WHERE id = ?`, args: [...entries.map(value), meetingId] })
}

// Added in place, so a step written meanwhile (the end of the call while the coworker writes in it) is kept.
export async function appendMeetingEvent(agentId: string, meetingId: string, event: MeetingEvent): Promise<void> {
    const { client } = await getSystemDb(agentId)
    await client.execute({ sql: "UPDATE meetings SET events_json = json_insert(events_json, '$[#]', json(?)) WHERE id = ?", args: [JSON.stringify(event), meetingId] })
}

// True for the one caller that gets to wake the conversation with the end of the call: the bot may tell
// it more than once.
export async function claimMeetingEndWake(agentId: string, meetingId: string, at: string): Promise<boolean> {
    const { client } = await getSystemDb(agentId)
    const result = await client.execute({ sql: 'UPDATE meetings SET end_woke_at = ? WHERE id = ? AND end_woke_at IS NULL', args: [at, meetingId] })
    return result.rowsAffected === 1
}
