import { describe, expect, it } from 'vitest'

import { conversationPinOf, conversationPinSchema, splitConversationPins, withConversationPin } from './conversation-pins.js'

const AGENT = '3f6c1d2e-4a5b-4c7d-8e9f-0a1b2c3d4e5f'
const THREAD = '6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f'

describe('the pins of the conversations list', () => {
    it('names a General by its coworker, so a reset keeps its pin, and any other conversation by its id', () => {
        expect(conversationPinOf({ id: THREAD, agentId: AGENT, general: false })).toBe(THREAD)
        const general = conversationPinOf({ id: THREAD, agentId: AGENT, general: true })
        expect(general).toBe(conversationPinOf({ id: 'the next one', agentId: AGENT, general: true }))
        expect(splitConversationPins([THREAD, general])).toEqual({ conversationIds: [THREAD], generalAgentIds: [AGENT] })
        expect([THREAD, general].every(pin => conversationPinSchema.safeParse(pin).success)).toBe(true)
    })

    it('takes nothing the database could not compare to an id', () => {
        expect(['', 'general:', 'general:foreman', `other:${AGENT}`, `GENERAL:${AGENT}`, THREAD.toUpperCase(), `${THREAD} `].filter(pin => conversationPinSchema.safeParse(pin).success)).toEqual([])
    })

    it('keeps the order of pinning', () => {
        expect(withConversationPin(['a'], { pin: 'b', pinned: true })).toEqual(['a', 'b'])
        expect(withConversationPin(['a', 'b'], { pin: 'a', pinned: true })).toEqual(['a', 'b'])
        expect(withConversationPin(['a', 'b'], { pin: 'a', pinned: false })).toEqual(['b'])
    })
})
