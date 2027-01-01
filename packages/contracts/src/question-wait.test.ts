import { describe, expect, it } from 'vitest'

import { QUESTION_ATTEMPTS, questionRetryMs, runUnderWay, writtenBefore } from './question-wait.js'

const STARTED_AT = '2026-12-31T09:00:00.000Z'
const saidAt = (createdAt?: string) => ({ id: 'u1', metadata: { createdAt } })

describe('the wait for the question of a run', () => {
    it('outlasts the summary of a long conversation, and ends', () => {
        const waited = Array.from({ length: QUESTION_ATTEMPTS }, (_, attempt) => questionRetryMs(attempt)).reduce((sum, ms) => sum + ms, 0)
        expect(waited).toBe(120_000)
    })

    it('tells a message left unanswered before the run from the one it answers', () => {
        expect(writtenBefore(saidAt('2026-12-31T08:50:00.000Z'), STARTED_AT)).toBe(true)
        expect(writtenBefore(saidAt('2026-12-31T09:00:02.000Z'), STARTED_AT)).toBe(false)
    })

    it('takes a message for the one the run answers when a date is missing', () => {
        expect(writtenBefore(saidAt(), STARTED_AT)).toBe(false)
        expect(writtenBefore(saidAt('2026-12-31T08:50:00.000Z'), undefined)).toBe(false)
        expect(writtenBefore(undefined, STARTED_AT)).toBe(false)
    })

    it('knows a run is under way from its first step, or the first call of a plan whose turn is one step', () => {
        expect(runUnderWay({ stepCount: 1 })).toBe(true)
        expect(runUnderWay({ stepCount: 0, toolCallCount: 2 })).toBe(true)
        expect(runUnderWay({ stepCount: 0, toolCallCount: 0 })).toBe(false)
        expect(runUnderWay(null)).toBe(false)
    })
})
