import { describe, expect, it } from 'vitest'

import { conversationState, coworkerDetail, coworkerNeedsYou, coworkerState, type CoworkerLineSubject, type CoworkerLineTranslator } from './coworker-line.js'

const t: CoworkerLineTranslator = (key, values) => (values ? `${key}:${Object.values(values).join(',')}` : key)
const subject = (patch: Partial<CoworkerLineSubject> = {}): CoworkerLineSubject => ({ status: 'idle', paused: false, description: 'Books the trips', latest: { title: 'Lisbon offsite', updatedAt: '2026-12-21T10:00:00Z', lastMessage: { text: 'Booked.', mine: false } }, ...patch })

describe('where a coworker stands', () => {
    it('says first what it needs from you, then what it does, then a result nobody opened', () => {
        expect(coworkerState('waiting_human', false, true)).toBe('waiting')
        expect(coworkerState('error', false, true)).toBe('error')
        expect(coworkerState('working', false, true)).toBe('working')
        expect(coworkerState('idle', false, true)).toBe('done')
        expect(coworkerState('idle', false, false)).toBe('rest')
        expect(coworkerState('offline', false, false)).toBe('asleep')
    })

    it('never shows a paused coworker waiting nor working', () => {
        expect(coworkerState('waiting_human', true, false)).toBe('paused')
        expect(coworkerState('working', true, false)).toBe('paused')
    })

    it('needs you for a question, a result or an error only', () => {
        expect(['waiting', 'done', 'error'].every(state => coworkerNeedsYou(state as never))).toBe(true)
        expect(['working', 'rest', 'asleep', 'paused'].some(state => coworkerNeedsYou(state as never))).toBe(false)
    })
})

describe('the line after the chip', () => {
    it('never says the state again', () => {
        expect(coworkerDetail(subject({ status: 'waiting_human' }), 'waiting', t)).toBe('Lisbon offsite')
        expect(coworkerDetail(subject({ status: 'working' }), 'working', t)).toBe('Lisbon offsite')
        expect(coworkerDetail(subject({ status: 'error' }), 'error', t)).toBe('Lisbon offsite')
    })

    it('reads where it left off at rest, and why it sleeps', () => {
        expect(coworkerDetail(subject(), 'rest', t)).toBe('Booked.')
        expect(coworkerDetail(subject({ status: 'offline' }), 'asleep', t)).toBe('line.asleepAbout:Books the trips')
        expect(coworkerDetail(subject({ paused: true }), 'paused', t)).toBe('line.paused')
    })
})

describe('where one conversation stands', () => {
    it.each([
        ['awaiting_question', false, 'waiting'],
        ['awaiting_approval', false, 'waiting'],
        ['awaiting_ack', false, 'waiting'],
        ['error', true, 'error'],
        ['working', false, 'working'],
        ['idle', true, 'done'],
        ['idle', false, 'rest'],
    ] as const)('%s, unseen %s: %s', (status, unseen, state) => {
        expect(conversationState(status, unseen)).toBe(state)
    })
})
