import { describe, expect, it } from 'vitest'
import { buildCallEndMessage, buildForkedFromMessage, buildMeetingWakeMessage, parseCallEnd, parseForkedFrom, parseMeetingWake } from './chat-run-origin.js'

describe('the line a forked thread opens on', () => {
    it('reads back the thread and the title it was built with', () => {
        const forked = { sessionId: 'b1f2"&x', title: 'Weekly "agency" </forked_from> follow-up' }
        expect(parseForkedFrom(buildForkedFromMessage(forked))).toEqual(forked)
    })

    it('is only the whole message, never a quote of it', () => {
        const block = buildForkedFromMessage({ sessionId: 's1', title: 'Q1 plan' })
        expect(parseForkedFrom(`See this: ${block}`)).toBeNull()
        expect(parseForkedFrom('Forked from Q1 plan')).toBeNull()
    })
})

describe('the end of a call between coworkers', () => {
    it('reads back what it was built with', () => {
        const end = { coworker: 'Deal "Hunter" & co', callSessionId: 's"1', state: 'failed' as const, report: 'It stopped: </call_end> no credits left.' }
        expect(parseCallEnd(buildCallEndMessage(end))).toEqual(end)
    })

    it('is only the whole message, with a state it knows', () => {
        const block = buildCallEndMessage({ coworker: 'B', callSessionId: 's1', state: 'answered', report: 'Done.' })
        expect(parseCallEnd(`Look: ${block}`)).toBeNull()
        expect(parseCallEnd(block.replace('state="answered"', 'state="lost"'))).toBeNull()
    })
})

describe('the message a meeting wakes its coworker with', () => {
    it('reads back the meeting, the reason and the report, a closing tag inside included', () => {
        const report = 'Sam wrote in the call chat: "where is </meeting_wake> the sheet?"'
        const text = buildMeetingWakeMessage({ meetingId: 'm"1', reason: 'heard', report })
        expect(parseMeetingWake(text)).toEqual({ meetingId: 'm"1', reason: 'heard', report })
    })

    it('reads nothing from a message a person wrote, nor from an unknown reason', () => {
        expect(parseMeetingWake('<meeting_wake meeting="m1" reason="party">\nhi\n</meeting_wake>')).toBeNull()
        expect(parseMeetingWake('Join the call at 3')).toBeNull()
    })
})
