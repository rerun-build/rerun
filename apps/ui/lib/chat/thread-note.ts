import { isRecord, SESSION_ARCHIVED } from '@rerun/contracts'

import { asString, requireString } from '@/lib/mcp/args'

const THREAD_NOTE_MAX_CHARS = 10_000

// The one conversation named without an id: the lists the model reads leave it out.
export const GENERAL_THREAD = 'general'

export const NOT_THE_COWORKERS_NOTE = 'only the coworker posts a note'

const ARCHIVED = 'This conversation is archived, so nothing was posted: a person restores it first.'

export function noteTextOf(args: Record<string, unknown>): string {
    const message = requireString(args.message, 'message').trim()
    if (!message) throw new Error('Pass message: the note itself, as the people of that conversation will read it.')
    if (message.length > THREAD_NOTE_MAX_CHARS) throw new Error(`A note holds ${THREAD_NOTE_MAX_CHARS} characters at most: this one has ${message.length}.`)
    return message
}

// Where a note would go unread, or cost someone a message: refused before anything is sent.
export function assertTakesNote(row: { source: string | null; status: string | null; channel: string | null; archived_at: string | null }): void {
    if (row.archived_at) throw new Error(ARCHIVED)
    if (row.channel) throw new Error('This conversation is read in Slack, Teams or Telegram, where your note would not show: tell the person to write there.')
    // The engine drops the message a trigger left waiting as soon as anything else is said.
    if (row.source === 'trigger' && row.status === 'awaiting_ack') throw new Error('This conversation holds a message that waits for a person to check it, and a note would drop it: they open the conversation and decide first.')
}

export async function noteRefusal(res: Response): Promise<Error> {
    const body: unknown = await res.json().catch(() => null)
    const error = isRecord(body) ? asString(body.error) : undefined
    if (error === 'run_in_flight') return new Error('This conversation is still working, so nothing was posted: try again once it is done.')
    if (error === SESSION_ARCHIVED) return new Error(ARCHIVED)
    return new Error(`Nothing was posted. ${error ?? `The conversation could not be reached (${res.status}).`}`)
}

export function notePosted(sessionId: string) {
    return {
        sessionId,
        posted: true,
        next: 'Your note is in that conversation, and a run of yours carries on from it there. Tell the person it is posted, in one line, without waiting for that run nor saying what it will answer.',
    }
}
