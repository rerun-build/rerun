import { describe, expect, it } from 'vitest'
import { meetBotEventSchema, updateOf } from './events.js'

const AT = '2026-12-21T10:00:00.000Z'
const read = (event: unknown) => updateOf(meetBotEventSchema.parse(event))

describe('what the bot of a call says, as the meeting keeps it', () => {
    it('follows the door, the call and its end', () => {
        expect(read({ type: 'state', at: AT, status: 'joining' })).toBeNull()
        expect(read({ type: 'state', at: AT, status: 'awaiting_admission' })).toEqual({ kind: 'state', at: AT, state: 'waiting' })
        expect(read({ type: 'state', at: AT, status: 'active' })).toEqual({ kind: 'state', at: AT, state: 'live' })
        for (const reason of ['stopped', 'left_alone', 'max_bot_time_exceeded']) expect(read({ type: 'state', at: AT, status: 'completed', reason })).toEqual({ kind: 'state', at: AT, state: 'ended' })
    })

    it('names why it could not stay or get in', () => {
        expect(read({ type: 'state', at: AT, status: 'completed', reason: 'evicted' })).toMatchObject({ state: 'failed', failure: 'removed' })
        expect(read({ type: 'state', at: AT, status: 'failed', reason: 'awaiting_admission_rejected' })).toMatchObject({ state: 'failed', failure: 'denied' })
        expect(read({ type: 'state', at: AT, status: 'failed', reason: 'awaiting_admission_timeout' })).toMatchObject({ state: 'failed', failure: 'denied' })
        expect(read({ type: 'state', at: AT, status: 'failed', reason: 'join_failure' })).toMatchObject({ state: 'failed', failure: 'unavailable' })
        expect(read({ type: 'state', at: AT, status: 'failed', reason: 'stopped' })).toEqual({ kind: 'state', at: AT, state: 'ended' })
    })

    it('never blames the host when Google turned the guest away', () => {
        const detail = 'google_meet_join_refused: Google Meet refused the join on 10 of 10 knocks'
        expect(read({ type: 'state', at: AT, status: 'failed', reason: 'awaiting_admission_rejected', detail })).toMatchObject({ state: 'failed', failure: 'unavailable' })
    })

    it('keeps the finished sentences and the chat, never a draft', () => {
        expect(read({ type: 'transcript', at: AT, speaker: 'Sam', text: ' Bonjour ', completed: true })).toEqual({ kind: 'transcript', at: AT, speaker: 'Sam', text: 'Bonjour' })
        expect(read({ type: 'transcript', at: AT, speaker: 'Sam', text: 'Bonj', completed: false })).toBeNull()
        expect(read({ type: 'chat', at: AT, from: 'Sam', text: 'Tu me reçois ?' })).toEqual({ kind: 'chat', at: AT, from: 'Sam', text: 'Tu me reçois ?' })
        expect(read({ type: 'chat_sent', at: AT, posted: true })).toBeNull()
    })
})
