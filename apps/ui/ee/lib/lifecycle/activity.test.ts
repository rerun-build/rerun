import { describe, expect, it } from 'vitest'
import { activeDaysBetween, activeDaysWithin } from './activity'

const NOW = new Date('2026-09-30T18:00:00.000Z')

describe('activeDaysWithin', () => {
    it('counts today and the days before it, up to the window', () => {
        const days = new Set(['2026-09-30', '2026-09-20', '2026-09-01', '2026-08-31'])
        expect(activeDaysWithin(days, NOW, 30)).toBe(3)
        expect(activeDaysWithin(days, NOW, 1)).toBe(1)
        expect(activeDaysWithin(new Set(), NOW, 30)).toBe(0)
    })
})

describe('activeDaysBetween', () => {
    it('counts a slice of the past, its start included and its end left out', () => {
        const days = new Set(['2026-09-30', '2026-09-23', '2026-09-22', '2026-09-03'])
        expect(activeDaysBetween(days, NOW, 0, 7)).toBe(1)
        expect(activeDaysBetween(days, NOW, 7, 28)).toBe(3)
    })
})
