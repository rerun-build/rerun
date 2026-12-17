import { describe, expect, it } from 'vitest'
import { buildCallEndMessage, buildForkedFromMessage, parseCallEnd, parseForkedFrom } from './chat-run-origin.js'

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
