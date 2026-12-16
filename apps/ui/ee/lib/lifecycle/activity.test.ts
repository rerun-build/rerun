import { describe, expect, it } from 'vitest'
import { activeDaysBetween, activeDaysWithin, isUsageDropping } from './activity'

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

describe('isUsageDropping', () => {
    const daysAgo = (...offsets: number[]) => new Set(offsets.map(offset => new Date(NOW.getTime() - offset * 24 * 60 * 60_000).toISOString().slice(0, 10)))

    it('holds when the last seven full days fall under half the weekly average of the three weeks before', () => {
        expect(isUsageDropping(daysAgo(10, 11, 12, 15, 16, 20, 21, 25, 26), NOW)).toBe(true)
        expect(isUsageDropping(daysAgo(3, 10, 11, 12, 15, 16, 20, 21, 25, 26), NOW)).toBe(true)
    })

    it('does not hold for a steady week, nor for someone who was not coming back before', () => {
        expect(isUsageDropping(daysAgo(1, 2, 10, 11, 15, 16, 20, 21), NOW)).toBe(false)
        expect(isUsageDropping(daysAgo(1), NOW)).toBe(false)
        expect(isUsageDropping(new Set(), NOW)).toBe(false)
    })

    it('leaves today out: a visitor of every Monday is not dropping on a Monday morning', () => {
        expect(isUsageDropping(daysAgo(7, 14, 21, 28), NOW)).toBe(false)
    })

    it('needs two days a week before: a once-a-week visitor who skips a week is not dropping', () => {
        expect(isUsageDropping(daysAgo(14, 21, 28), NOW)).toBe(false)
    })
})
