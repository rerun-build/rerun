import { describe, expect, it } from 'vitest'

import { activeFirstDays, moreTimeOpensAt, moreTimeTier, type MoreTimeFacts } from './more-time'

const HOUR = 60 * 60_000
const DAY = 24 * HOUR
const STARTED = new Date('2026-12-10T18:00:00.000Z')
const ENDS = new Date(STARTED.getTime() + 5 * DAY)
const LAST_DAY = new Date(ENDS.getTime() - 6 * HOUR)

function facts(overrides: Partial<MoreTimeFacts> = {}): MoreTimeFacts {
    return { trialing: true, startedAt: STARTED, endsAt: ENDS, cancelling: false, hasCard: true, claimedAt: null, coworkerLaunched: true, activeDays: new Set(['2026-12-10', '2026-12-11', '2026-12-13']), ...overrides }
}

describe('activeFirstDays', () => {
    it('counts the days among the first four of the trial, its first day included', () => {
        expect(activeFirstDays(new Set(['2026-12-09', '2026-12-10', '2026-12-13', '2026-12-14']), STARTED)).toBe(2)
    })
})

describe('moreTimeTier', () => {
    it('offers the days on the last day of a trial with a card, to someone back 3 days out of 4', () => {
        expect(moreTimeTier(facts(), LAST_DAY)).toBe('regular')
        expect(moreTimeTier(facts({ coworkerLaunched: false }), LAST_DAY)).toBe('regular')
    })

    it('offers them too to someone who launched a coworker but came back only 1 or 2 days', () => {
        expect(moreTimeTier(facts({ activeDays: new Set(['2026-12-10', '2026-12-11']) }), LAST_DAY)).toBe('light')
        expect(moreTimeTier(facts({ activeDays: new Set(['2026-12-12']) }), LAST_DAY)).toBe('light')
    })

    it('offers nothing to someone who launched no coworker, or never came back', () => {
        expect(moreTimeTier(facts({ activeDays: new Set(['2026-12-10']), coworkerLaunched: false }), LAST_DAY)).toBeNull()
        expect(moreTimeTier(facts({ activeDays: new Set() }), LAST_DAY)).toBeNull()
    })

    it('waits for the last day and stops at the end of the trial', () => {
        expect(moreTimeOpensAt(ENDS)).toEqual(new Date(ENDS.getTime() - DAY))
        expect(moreTimeTier(facts(), new Date(ENDS.getTime() - DAY - HOUR))).toBeNull()
        expect(moreTimeTier(facts(), ENDS)).toBeNull()
    })

    it('offers nothing to a trial cancelled, without a card, or that took it already', () => {
        expect(moreTimeTier(facts({ cancelling: true }), LAST_DAY)).toBeNull()
        expect(moreTimeTier(facts({ hasCard: false }), LAST_DAY)).toBeNull()
        expect(moreTimeTier(facts({ claimedAt: new Date() }), LAST_DAY)).toBeNull()
        expect(moreTimeTier(facts({ trialing: false }), LAST_DAY)).toBeNull()
    })

    it('offers nothing once the three days no longer fit under the ceiling of every extension', () => {
        const eightDays = new Date(STARTED.getTime() + 8 * DAY)
        expect(moreTimeTier(facts({ endsAt: eightDays }), new Date(eightDays.getTime() - HOUR))).toBeNull()
        const sevenDays = new Date(STARTED.getTime() + 7 * DAY)
        expect(moreTimeTier(facts({ endsAt: sevenDays }), new Date(sevenDays.getTime() - HOUR))).toBe('regular')
    })
})
