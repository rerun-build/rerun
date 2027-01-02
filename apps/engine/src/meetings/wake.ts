import { buildMeetingWakeMessage, isMeetingOngoing, sleep, type MeetingFailure, type MeetingWakeReason } from '@rerun/contracts'
import { agentExists } from '../agents/loader.js'
import { getAgent } from '../agents/registry.js'
import { claimMeetingEndWake, getMeeting, type MeetingRow } from '../db/repos/meetings.js'
import { getSession, isArchived } from '../db/repos/sessions.js'
import { newId } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { conversationDeadline, waitForFreeConversation, type ConversationWait } from '../runtime/conversation-free.js'
import { startHeadlessRun } from '../runtime/headless-run.js'
import { HUB_RETRY_MS, wakeRights } from '../runtime/person-access.js'
import { claimSession, releaseSession } from '../runtime/run-control.js'
import type { Heard } from './apply.js'
import { transcriptTail } from './transcript.js'

// A coworker in a call is woken in the conversation it was sent from: when someone speaks to it in the
// call, with everything said to it since it last answered, and once at the end of the call, to write
// the summary and do the follow-up. Each wake waits for the conversation to be free, so a person
// chatting with it at that moment is answered first.

export type MeetingWakeDeps = ConversationWait & { start?: typeof startHeadlessRun }

const FAILURE_WORDS: Record<MeetingFailure, string> = {
    invalidLink: 'the link does not open a call',
    denied: 'nobody let you in (the host refused, left you in the waiting room, or never started the call)',
    removed: 'someone removed you from the call',
    unavailable: 'the call could not be reached from this machine (the service may have refused the guest, or the bot stopped)',
    cancelled: 'the workspace machine was made smaller and no longer runs calls: calls need a Medium machine or larger',
    busy: 'you were already in another call when it started, and you sit in one call at a time',
}

// An answer in a call is worth giving while the call goes on: past this, the question is dropped.
const HEARD_GIVE_UP_MS = 10 * 60_000

const pending = new Map<string, Heard[]>()
const keyOf = (agentId: string, meetingId: string) => `${agentId}:${meetingId}`

// Claimed before the run starts, as the end of a call between coworkers is: two wakes, or a wake and a
// person's message, never run side by side in one conversation. `build` reads the meeting once the
// conversation is ours, and returns null when there is nothing to say any more.
async function deliver(meeting: MeetingRow, reason: MeetingWakeReason, deps: MeetingWakeDeps, build: () => Promise<string | null>): Promise<void> {
    const wait = { ...deps, until: conversationDeadline(deps) }
    for (;;) {
        const runId = newId()
        do {
            if (!(await waitForFreeConversation(meeting.agentId, meeting.sessionId, wait))) return logger.warn({ agentId: meeting.agentId, meetingId: meeting.id }, 'meeting wake not delivered: the conversation stayed busy')
            if (!agentExists(meeting.agentId)) return
        } while (claimSession(meeting.sessionId, runId))
        let started = false
        try {
            if (isArchived(await getSession(meeting.agentId, meeting.sessionId))) return
            const rights = await wakeRights(meeting.agentId, { source: 'meeting', meetingId: meeting.id, reason }, meeting.personId ?? undefined)
            if (rights.state === 'refused') return
            if (rights.state === 'ready') {
                const report = await build()
                if (!report) return
                const agent = await getAgent(meeting.agentId)
                const message = buildMeetingWakeMessage({ meetingId: meeting.id, reason, report })
                await (deps.start ?? startHeadlessRun)(agent, meeting.sessionId, message, undefined, rights.trigger, { runId })
                started = true
                return
            }
        } finally {
            if (!started) releaseSession(runId)
        }
        if (Date.now() > wait.until) return logger.warn({ agentId: meeting.agentId, meetingId: meeting.id }, 'meeting wake not delivered: the hub did not answer')
        await sleep(deps.pollMs ?? HUB_RETRY_MS)
    }
}

function heardReport(meeting: MeetingRow, heard: Heard[], tail: string): string {
    const said = heard.map(item => `- ${item.from} ${item.spoken ? 'said' : 'wrote in the call chat'}: ${item.text}`).join('\n')
    return [
        `You are in the call "${meeting.title}" (meeting ${meeting.id}). Someone spoke to you there:`,
        said,
        tail ? `The last lines of the call:\n${tail}` : '',
        'Answer in the call chat with meeting_chat_send (`meetingId`, `text`) when you can help: an answer, a figure, a file or a fact you find with your tools. Keep it short and plain, the call chat shows plain text. When it was not for you or you have nothing useful to add, write nothing in the call. Do not write a message here either: the person sees the call on its card.',
    ]
        .filter(Boolean)
        .join('\n\n')
}

export function endReport(meeting: MeetingRow): string {
    if (meeting.state === 'failed' && !meeting.liveAt) {
        const why = meeting.failure ? FAILURE_WORDS[meeting.failure] : 'the call could not be reached'
        return `You could not join the call "${meeting.title}": ${why}. Tell the person in one short line, and what they can do (send another link, let you in, try again from the card).`
    }
    const minutes = meeting.liveAt && meeting.endedAt ? Math.max(1, Math.round((Date.parse(meeting.endedAt) - Date.parse(meeting.liveAt)) / 60_000)) : null
    return [
        `The call "${meeting.title}" (meeting ${meeting.id}) is over${minutes ? ` after ${minutes} min` : ''}. ${meeting.failure === 'removed' ? 'Someone removed you from it: tell the person.' : 'You have left it.'}`,
        meeting.transcriptPath ? `What was said and written there is in your file ${meeting.transcriptPath}: read it.` : 'Nothing was transcribed.',
        'Write a short summary and the actions agreed, each with who does it, and record them with meeting_recap: the meeting card shows them. Then do the follow-up the person asked for when sending you (an email to the attendees, tasks, a note in a file), with your usual tools. Finish with a few lines here for the person.',
    ].join('\n\n')
}

export function wakeOnHeard(meeting: MeetingRow, heard: Heard, deps: MeetingWakeDeps = {}): void {
    const key = keyOf(meeting.agentId, meeting.id)
    const queued = pending.get(key)
    if (queued) return void queued.push(heard)
    const queue = [heard]
    pending.set(key, queue)
    // What is said once this wake has taken its queue starts the next one.
    const release = () => {
        if (pending.get(key) === queue) pending.delete(key)
    }
    void (async () => {
        try {
            await deliver(meeting, 'heard', { giveUpMs: HEARD_GIVE_UP_MS, ...deps }, async () => {
                const current = await getMeeting(meeting.agentId, meeting.id)
                release()
                if (!current || !isMeetingOngoing(current.state)) return null
                const tail = current.transcriptPath ? await transcriptTail(current.agentId, current.transcriptPath) : ''
                return heardReport(current, queue, tail)
            })
        } catch (err) {
            logger.warn({ err, agentId: meeting.agentId, meetingId: meeting.id }, 'meeting wake failed')
        } finally {
            release()
        }
    })()
}

export async function wakeOnEnd(agentId: string, meetingId: string, deps: MeetingWakeDeps = {}): Promise<void> {
    pending.delete(keyOf(agentId, meetingId))
    const meeting = await getMeeting(agentId, meetingId)
    if (!meeting) return
    await deliver(meeting, 'end', deps, async () => {
        // Once, across restarts too: the bot may tell the end more than once.
        if (!(await claimMeetingEndWake(agentId, meetingId, new Date().toISOString()))) return null
        const current = (await getMeeting(agentId, meetingId)) ?? meeting
        return endReport(current)
    })
}
