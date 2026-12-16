import { describe, expect, it } from 'vitest'
import { buildForkedFromMessage, parseForkedFrom } from './chat-run-origin.js'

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
