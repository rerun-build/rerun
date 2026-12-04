import { describe, expect, it } from 'vitest'

import { keepOlderTurns, lastEngineUserId, withOlderPage, withTail } from './transcript-window'

const user = (id: string) => ({ id, role: 'user' as const, parts: [] })
const reply = (id: string) => ({ id, role: 'assistant' as const, parts: [] })

describe('lastEngineUserId', () => {
    it('skips a message streamed in this tab, still under the id the SDK gave it', () => {
        expect(lastEngineUserId([user('engine-u1'), reply('engine-a1'), user('sdk-2'), reply('sdk-3')])).toBe('engine-u1')
    })

    it('answers null for a chat that holds no message of the engine yet', () => {
        expect(lastEngineUserId([user('sdk-1')])).toBeNull()
        expect(lastEngineUserId([])).toBeNull()
    })
})

describe('withTail', () => {
    const held = [user('engine-u1'), reply('engine-a1'), user('engine-u2'), reply('engine-a2-partial')]

    it('keeps what comes before the turn read again and puts the tail after it', () => {
        const next = withTail(held, { messages: [user('engine-u2'), reply('engine-a2'), user('engine-u3')], olderCursor: 'engine-u2', from: 'engine-u2' })
        expect(next.map(m => m.id)).toEqual(['engine-u1', 'engine-a1', 'engine-u2', 'engine-a2', 'engine-u3'])
    })

    it('starts over on a tail whose message is gone', () => {
        const next = withTail(held, { messages: [user('engine-u9')], olderCursor: null, from: null })
        expect(next.map(m => m.id)).toEqual(['engine-u9'])
    })
})

describe('keepOlderTurns', () => {
    it('keeps the older turns that arrived while the history was read', () => {
        const live = [user('engine-u0'), reply('engine-a0'), user('engine-u1'), reply('engine-a1')]
        const read = [user('engine-u1'), reply('engine-a1-done')]
        expect(keepOlderTurns(live, read).map(m => m.id)).toEqual(['engine-u0', 'engine-a0', 'engine-u1', 'engine-a1-done'])
    })

    it('takes the history as it is when it already starts the conversation', () => {
        const live = [user('engine-u1'), reply('sdk-2')]
        expect(keepOlderTurns(live, [user('engine-u1'), reply('engine-a1')]).map(m => m.id)).toEqual(['engine-u1', 'engine-a1'])
    })
})

describe('withOlderPage', () => {
    it('puts the older turns above, without a message twice', () => {
        const live = [user('engine-u2'), reply('engine-a2')]
        const page = { messages: [user('engine-u1'), reply('engine-a1'), user('engine-u2')], olderCursor: 'engine-u1' }
        expect(withOlderPage(live, page).map(m => m.id)).toEqual(['engine-u1', 'engine-a1', 'engine-u2', 'engine-a2'])
    })
})
