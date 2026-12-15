import { describe, expect, it } from 'vitest'
import { PLAN_NUDGE_ACTIVE_MINUTES, planNudgeDue, planNudgeSlotOpen } from './plan-nudge.js'

const NOW = Date.parse('2026-12-15T12:00:00Z')
const daysAgo = (days: number) => new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString()
const due = (shownAt: string[], activeMinutes = PLAN_NUDGE_ACTIVE_MINUTES, sessionMinutes = 5) => planNudgeDue({ shownAt, activeMinutes, sessionMinutes, now: NOW })

describe('planNudgeDue', () => {
    it('waits for the active minutes before the first show', () => {
        expect(due([], PLAN_NUDGE_ACTIVE_MINUTES - 1)).toBe(false)
        expect(due([], PLAN_NUDGE_ACTIVE_MINUTES)).toBe(true)
    })

    it('never opens as the app loads', () => {
        expect(due([], 100, 0)).toBe(false)
    })

    it('comes back once, three days after the first show', () => {
        expect(due([daysAgo(2)])).toBe(false)
        expect(due([daysAgo(3)])).toBe(true)
    })

    it('stops after the second show', () => {
        expect(due([daysAgo(10), daysAgo(5)])).toBe(false)
    })

    it('reads a date it cannot parse as never shown', () => {
        expect(due(['not a date'])).toBe(true)
    })
})

describe('planNudgeSlotOpen', () => {
    it('holds the gap and the count without the minutes', () => {
        expect(planNudgeSlotOpen([], NOW)).toBe(true)
        expect(planNudgeSlotOpen([daysAgo(0)], NOW)).toBe(false)
        expect(planNudgeSlotOpen([daysAgo(3)], NOW)).toBe(true)
        expect(planNudgeSlotOpen([daysAgo(10), daysAgo(5)], NOW)).toBe(false)
    })
})
