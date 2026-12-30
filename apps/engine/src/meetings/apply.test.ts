import { describe, expect, it } from 'vitest'
import type { MeetingRow } from '../db/repos/meetings.js'
import { applyUpdate } from './apply.js'

const AT = '2026-12-17T14:00:00.000Z'
const LATER = '2026-12-17T14:42:00.000Z'

const row = (patch: Partial<MeetingRow> = {}): MeetingRow => ({
    id: 'm1',
    agentId: 'a1',
    sessionId: 's1',
    botId: 'bot_1',
    provider: 'meet',
    title: 'Weekly pipeline review',
    url: 'https://meet.google.com/abc-defg-hij',
    state: 'joining',
    failure: null,
    events: [],
    recap: null,
    transcriptPath: 'meetings/2026-12-17-weekly-pipeline-review.md',
    startedAt: AT,
    liveAt: null,
    endedAt: null,
    endWokeAt: null,
    joinAt: null,
    intro: null,
    personId: null,
    ...patch,
})

describe('applyUpdate', () => {
    it('lets the coworker in straight away, or after the waiting room, and tells the person it waits', () => {
        const waiting = applyUpdate(row(), { kind: 'state', at: AT, state: 'waiting' }, 'Ava')
        expect(waiting).toEqual({ patch: { state: 'waiting', events: [{ at: AT, kind: 'waiting' }] }, notifyWaiting: true })
        expect(applyUpdate(row({ state: 'waiting', events: [{ at: AT, kind: 'waiting' }] }), { kind: 'state', at: LATER, state: 'live' }, 'Ava').patch).toEqual({ state: 'live', liveAt: LATER, events: [{ at: AT, kind: 'waiting' }, { at: LATER, kind: 'admitted' }] })
        expect(applyUpdate(row(), { kind: 'state', at: AT, state: 'live' }, 'Ava').patch.events).toEqual([{ at: AT, kind: 'joined' }])
        expect(applyUpdate(row({ state: 'live' }), { kind: 'state', at: AT, state: 'live' }, 'Ava')).toEqual({ patch: {} })
    })

    it('ends the call once and wakes the coworker for the summary', () => {
        const ended = applyUpdate(row({ state: 'live', liveAt: AT }), { kind: 'state', at: LATER, state: 'ended' }, 'Ava')
        expect(ended).toEqual({ patch: { state: 'ended', endedAt: LATER, events: [{ at: LATER, kind: 'left' }] }, wakeEnd: true })
        expect(applyUpdate(row({ state: 'ended', liveAt: AT }), { kind: 'state', at: LATER, state: 'ended' }, 'Ava')).toEqual({ patch: {} })
    })

    it('reads a call that ends before the bot was ever in it, or a refusal, as a failure with its reason', () => {
        expect(applyUpdate(row({ state: 'waiting' }), { kind: 'state', at: LATER, state: 'ended' }, 'Ava').patch).toMatchObject({ state: 'failed', events: [{ kind: 'failed' }] })
        expect(applyUpdate(row({ state: 'waiting' }), { kind: 'state', at: LATER, state: 'failed', failure: 'denied' }, 'Ava')).toEqual({ patch: { state: 'failed', failure: 'denied', endedAt: LATER, events: [{ at: LATER, kind: 'failed' }] }, wakeEnd: true })
    })

    it('ends a call the bot fell out of once it sat in it, so the summary still follows', () => {
        expect(applyUpdate(row({ state: 'live', liveAt: AT }), { kind: 'state', at: LATER, state: 'failed' }, 'Ava')).toEqual({ patch: { state: 'ended', endedAt: LATER, events: [{ at: LATER, kind: 'left' }] }, wakeEnd: true })
        expect(applyUpdate(row({ state: 'live', liveAt: AT }), { kind: 'state', at: LATER, state: 'failed', failure: 'removed' }, 'Ava').patch).toMatchObject({ state: 'failed', failure: 'removed' })
    })

    it('writes what is said down, and wakes the coworker only when it is spoken to', () => {
        const live = row({ state: 'live', liveAt: AT })
        expect(applyUpdate(live, { kind: 'transcript', at: AT, speaker: 'Sam', text: 'Q4 ends under target.' }, 'Ava Martin')).toEqual({ patch: {}, transcriptLine: '**Sam** (14:00): Q4 ends under target.' })
        expect(applyUpdate(live, { kind: 'transcript', at: AT, speaker: 'Sam', text: 'Ava, where is the forecast?' }, 'Ava Martin').heard).toEqual({ from: 'Sam', text: 'Ava, where is the forecast?', at: AT, spoken: true })
        expect(applyUpdate(live, { kind: 'chat', at: AT, from: 'Priya', text: 'Can someone share the deck?' }, 'Ava').heard).toEqual({ from: 'Priya', text: 'Can someone share the deck?', at: AT, spoken: false })
    })

    it('does not wake the coworker on its own message coming back from the call chat', () => {
        const posted = row({ state: 'live', liveAt: AT, events: [{ at: AT, kind: 'posted', text: 'The deck is in Sales › Q4.' }] })
        expect(applyUpdate(posted, { kind: 'chat', at: AT, from: 'Someone', text: 'The deck is in Sales › Q4.' }, 'Ava').heard).toBeUndefined()
        expect(applyUpdate(row({ state: 'live', liveAt: AT }), { kind: 'chat', at: AT, from: 'Ava Martin', text: 'Sent before its own record of it.' }, 'Ava Martin').heard).toBeUndefined()
    })
})

describe('a name said in the call', () => {
    const heardIn = (text: string, name: string) => applyUpdate(row({ state: 'live', liveAt: AT }), { kind: 'transcript', at: AT, speaker: 'Sam', text }, name).heard !== undefined

    it('finds the first name as a word, whatever its case', () => {
        expect(heardIn('ok AVA can you check', 'Ava Martin')).toBe(true)
        expect(heardIn('Java is slow', 'Ava')).toBe(false)
        expect(heardIn('Merci Élodie !', 'Élodie')).toBe(true)
    })
})
