import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import type { RunContext } from '../../runtime/context.js'
import { joinMeeting, leaveMeeting, postInMeeting, recordRecap, type MeetingOutcome, type MeetingRefusal } from '../../meetings/service.js'

const REFUSAL_WORDS: Record<MeetingRefusal, string> = {
    invalidLink: 'This link does not open a Google Meet, Microsoft Teams or Zoom call. Ask the person for the link of the call itself (meet.google.com/…, teams.microsoft.com/…, teams.live.com/… or zoom.us/j/…). A Zoom personal room link (zoom.us/my/…) is not enough: ask for the link of the meeting, with its number. A call on another platform (Webex, Whereby, Jitsi…) cannot be joined: say so, and offer to work from the recording or the notes after the call.',
    unavailable: 'Joining the call failed on this machine right now. Tell the person in one line and offer to try again in a moment.',
    machineBusy: 'This machine is already in as many calls as its size allows. Tell the person the call could not be joined now, and that a larger machine runs more calls at once.',
    notFound: 'No such meeting: use the meetingId join_meeting returned.',
    busy: 'You are already in another call. Leave it with leave_meeting first, or tell the person you are busy in it.',
    over: 'You are not in this call any more (it ended, or you were not let in yet): nothing was written there.',
    notEnded: 'This call has not ended with you in it: there is no summary to record. Tell the person what happened instead.',
}

function refused(outcome: Extract<MeetingOutcome<unknown>, { ok: false }>) {
    // The card in the chat offers the machine that runs calls: say it in one line, nothing more.
    if ('needsMachine' in outcome) return { status: 'needs_machine' as const, requiredSize: outcome.needsMachine, error: 'Calls need a Medium machine. The card in the chat offers it: say so in one short line.' }
    return { status: 'refused' as const, error: REFUSAL_WORDS[outcome.refusal] }
}

export function meetingTools(ctx: RunContext): ToolSet {
    return {
        join_meeting: tool({
            description:
                'Join a Google Meet, Microsoft Teams or Zoom call as a participant, under your own name, when the person gives you the link of a call or a calendar event that has one (sent by email, read in their calendar). You stay silent with your microphone off; what is said is transcribed in every language with who said it, and you are woken here when someone writes in the call chat or says your name, to answer there with meeting_chat_send. At the end of the call you are woken again to write the summary (meeting_recap) and do the follow-up. For a call that starts later, pass its start time as `joinAt`: you join then on your own, no schedule needed. The host may have to let you in from the waiting room. A Teams call of an organization that keeps guests out, or a Zoom call whose host turned off joining from the browser, cannot be joined: say so and offer to work from the recording or the notes instead. One call at a time.',
            inputSchema: z.object({
                url: z.string().describe('The link of the call: meet.google.com/…, teams.microsoft.com/…, teams.live.com/… or zoom.us/j/…'),
                title: z.string().max(120).optional().describe('The name of the meeting, as the invitation gives it. Short.'),
                joinAt: z.string().datetime({ offset: true }).optional().describe('ISO 8601 start time, for a call that has not started yet. Omit to join now.'),
                intro: z
                    .string()
                    .min(1)
                    .max(300)
                    .describe('What you write in the call chat once let in, in the language of the call: one line saying you are an AI assistant taking notes for the person who sent you.'),
            }),
            execute: async ({ url, title, joinAt, intro }) => {
                const joined = await joinMeeting(ctx.agent, ctx.sessionId, { url, title, joinAt, intro, personId: ctx.brainPerson?.id })
                if (!joined.ok) return refused(joined)
                const meeting = joined.value
                return { status: 'joining' as const, meetingId: meeting.id, agentId: ctx.agent.id, provider: meeting.provider, title: meeting.title, url: meeting.url, ...(meeting.joinAt ? { joinAt: meeting.joinAt } : {}), transcript: meeting.transcriptPath }
            },
        }),
        meeting_chat_send: tool({
            description: 'Write in the chat of the call you are in, seen by everyone in it: an answer to a question, a figure, a link. Short and plain, no Markdown.',
            inputSchema: z.object({ meetingId: z.string(), text: z.string().min(1).max(2_000) }),
            execute: async ({ meetingId, text }) => {
                const posted = await postInMeeting(ctx.agent, meetingId, text)
                return posted.ok ? { status: 'posted' as const } : refused(posted)
            },
        }),
        leave_meeting: tool({
            description: 'Leave the call you are in, or cancel a join planned for later.',
            inputSchema: z.object({ meetingId: z.string() }),
            execute: async ({ meetingId }) => {
                const left = await leaveMeeting(ctx.agent, meetingId)
                return left.ok ? { status: 'leaving' as const } : refused(left)
            },
        }),
        meeting_recap: tool({
            description: 'Record the summary of a call that ended and the actions agreed: the meeting card shows them to the person. Then do the follow-up with your usual tools.',
            inputSchema: z.object({
                meetingId: z.string(),
                summary: z.string().min(1).max(2_000).describe('Two or three sentences: what was decided.'),
                actions: z.array(z.string().max(300)).max(20).describe('One line per action agreed, with who does it.'),
            }),
            execute: async ({ meetingId, summary, actions }) => {
                const recorded = await recordRecap(ctx.agent, meetingId, { summary, actions })
                return recorded.ok ? { status: 'recorded' as const } : refused(recorded)
            },
        }),
    }
}
