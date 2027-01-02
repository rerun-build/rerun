import { describe, expect, it } from 'vitest'
import { firstWeekOf, isDue, isValidCron, isValidTimezone, nextRunAt, scheduleTimingText, weeksRefusal } from './cron.js'
import type { Schedule } from './loader.js'

function make(overrides: Partial<Schedule>): Schedule {
    return {
        slug: 'test',
        name: 'Test',
        description: '',
        enabled: true,
        cron: null,
        runAt: null,
        timezone: null,
        everyWeeks: null,
        weeksFrom: null,
        lastRunAt: null,
        countsFrom: null,
        connectionId: null,
        provider: null,
        model: null,
        effort: null,
        smartRoute: null,
        checkIn: false,
        kind: 'instruction',
        script: null,
        conversationId: null,
        body: 'do something',
        createdAt: '2026-06-01T00:00:00.000Z',
        ...overrides,
    }
}

describe('isValidCron', () => {
    it('accepts valid expressions', () => {
        expect(isValidCron('0 8 * * *')).toBe(true)
        expect(isValidCron('*/15 * * * *')).toBe(true)
    })
    it('rejects garbage', () => {
        expect(isValidCron('not a cron')).toBe(false)
        expect(isValidCron('99 99 99 99 99')).toBe(false)
    })
})

describe('isDue one-shot', () => {
    it('fires once the runAt time has passed', () => {
        const s = make({ runAt: '2026-06-02T10:00:00.000Z' })
        expect(isDue(s, new Date('2026-06-02T09:59:00.000Z'))).toBe(false)
        expect(isDue(s, new Date('2026-06-02T10:00:30.000Z'))).toBe(true)
    })
    it('does not fire again after it has run', () => {
        const s = make({ runAt: '2026-06-02T10:00:00.000Z', lastRunAt: '2026-06-02T10:00:05.000Z' })
        expect(isDue(s, new Date('2026-06-02T11:00:00.000Z'))).toBe(false)
    })
    it('never fires when disabled', () => {
        const s = make({ runAt: '2026-06-02T10:00:00.000Z', enabled: false })
        expect(isDue(s, new Date('2026-06-02T12:00:00.000Z'))).toBe(false)
    })
})

describe('isDue cron', () => {
    it('is due when the last scheduled time has not been run yet', () => {
        const s = make({ cron: '0 8 * * *', timezone: 'UTC', lastRunAt: '2026-06-01T08:00:00.000Z' })
        expect(isDue(s, new Date('2026-06-02T08:05:00.000Z'))).toBe(true)
    })
    it('is not due when already run for the current slot', () => {
        const s = make({ cron: '0 8 * * *', timezone: 'UTC', lastRunAt: '2026-06-02T08:00:10.000Z' })
        expect(isDue(s, new Date('2026-06-02T08:05:00.000Z'))).toBe(false)
    })
    it('counts from when it was given a new time rather than from its last run', () => {
        const s = make({ cron: '0 8 * * *', timezone: 'UTC', lastRunAt: '2026-06-01T07:00:00.000Z', countsFrom: '2026-06-02T08:02:00.000Z' })
        expect(isDue(s, new Date('2026-06-02T08:05:00.000Z'))).toBe(false)
        expect(isDue(s, new Date('2026-06-03T08:00:30.000Z'))).toBe(true)
    })
    it('fires on first ever evaluation after a scheduled time', () => {
        const s = make({ cron: '0 8 * * *', timezone: 'UTC' })
        expect(isDue(s, new Date('2026-06-02T08:05:00.000Z'))).toBe(true)
    })
})

describe('nextRunAt', () => {
    it('returns the next cron occurrence', () => {
        const s = make({ cron: '0 8 * * *', timezone: 'UTC' })
        expect(nextRunAt(s, new Date('2026-06-02T09:00:00.000Z'))).toBe('2026-06-03T08:00:00.000Z')
    })
    it('returns null for a spent one-shot', () => {
        const s = make({ runAt: '2026-06-02T10:00:00.000Z', lastRunAt: '2026-06-02T10:00:05.000Z' })
        expect(nextRunAt(s, new Date('2026-06-02T11:00:00.000Z'))).toBe(null)
    })
})

describe('isValidTimezone', () => {
    it('accepts the zones croner can run a schedule in', () => {
        expect(isValidTimezone('Europe/Paris')).toBe(true)
        expect(isValidTimezone('America/New_York')).toBe(true)
        expect(isValidTimezone('UTC')).toBe(true)
    })
    it('rejects names croner cannot convert to', () => {
        expect(isValidTimezone('Eastern')).toBe(false)
        expect(isValidTimezone('Europe/Pariss')).toBe(false)
    })
})

// A schedule whose timing can't be computed (a timezone or cron edited into the file by hand, or
// written before both were checked) must not throw: the scheduler checks every schedule of every
// agent in one tick, and a throw there ends the tick, and the process with it.
describe('a schedule croner cannot compute', () => {
    const now = new Date('2026-06-02T10:00:00.000Z')
    it('is never due and has no next run, with an unknown timezone', () => {
        const s = make({ cron: '0 8 * * *', timezone: 'Eastern' })
        expect(isDue(s, now)).toBe(false)
        expect(nextRunAt(s, now)).toBeNull()
    })
    it('is never due and has no next run, with a cron that does not parse', () => {
        const s = make({ cron: 'every morning' })
        expect(isDue(s, now)).toBe(false)
        expect(nextRunAt(s, now)).toBeNull()
    })
})

function runsBetween(s: Schedule, from: string, to: string): string[] {
    const runs: string[] = []
    let cursor = new Date(from)
    for (;;) {
        const next = nextRunAt(s, cursor)
        if (!next || next >= to) return runs
        runs.push(next)
        cursor = new Date(new Date(next).getTime() + 1000)
    }
}

describe('a routine every N weeks', () => {
    const mondays = make({ cron: '0 9 * * 1', timezone: 'Europe/Paris', everyWeeks: 2, weeksFrom: '2026-10-19' })

    it('runs one Monday out of two at 9:00 in its zone, across the change to winter time', () => {
        // Paris leaves summer time on 2026-10-25: 9:00 is 07:00Z before, 08:00Z after.
        expect(runsBetween(mondays, '2026-10-01T00:00:00.000Z', '2026-12-07T00:00:00.000Z')).toEqual([
            '2026-10-19T07:00:00.000Z',
            '2026-11-02T08:00:00.000Z',
            '2026-11-16T08:00:00.000Z',
            '2026-11-30T08:00:00.000Z',
        ])
    })

    it('keeps its weeks across the change to summer time', () => {
        const spring = make({ cron: '0 9 * * 1', timezone: 'Europe/Paris', everyWeeks: 2, weeksFrom: '2027-03-22' })
        expect(runsBetween(spring, '2027-03-15T00:00:00.000Z', '2027-04-26T00:00:00.000Z')).toEqual(['2027-03-22T08:00:00.000Z', '2027-04-05T07:00:00.000Z', '2027-04-19T07:00:00.000Z'])
    })

    it('fires only one week out of two when the scheduler ticks every hour for six weeks', () => {
        let s = { ...mondays }
        const fired: string[] = []
        for (let at = Date.parse('2026-10-12T00:00:00.000Z'); at < Date.parse('2026-11-23T00:00:00.000Z'); at += 3_600_000) {
            const now = new Date(at)
            if (!isDue(s, now)) continue
            fired.push(now.toISOString())
            s = { ...s, lastRunAt: now.toISOString() }
        }
        expect(fired).toEqual(['2026-10-19T07:00:00.000Z', '2026-11-02T08:00:00.000Z', '2026-11-16T08:00:00.000Z'])
    })

    it('catches up a missed run and keeps its weeks after it', () => {
        const missed = { ...mondays, lastRunAt: '2026-10-19T07:00:05.000Z' }
        expect(isDue(missed, new Date('2026-11-05T10:00:00.000Z'))).toBe(true)
        const caughtUp = { ...missed, lastRunAt: '2026-11-05T10:00:05.000Z' }
        expect(isDue(caughtUp, new Date('2026-11-09T09:00:00.000Z'))).toBe(false)
        expect(nextRunAt(caughtUp, new Date('2026-11-05T10:00:05.000Z'))).toBe('2026-11-16T08:00:00.000Z')
    })

    it('runs every day of its cron on its weeks, and not before its first week', () => {
        const twice = make({ cron: '0 9 * * 1,4', timezone: 'UTC', everyWeeks: 2, weeksFrom: '2026-11-04' })
        expect(runsBetween(twice, '2026-10-01T00:00:00.000Z', '2026-11-23T00:00:00.000Z')).toEqual(['2026-11-02T09:00:00.000Z', '2026-11-05T09:00:00.000Z', '2026-11-16T09:00:00.000Z', '2026-11-19T09:00:00.000Z'])
    })

    it('counts its weeks Monday to Sunday on the calendar of its zone', () => {
        // Sunday 23:00 in Los Angeles is Monday in UTC: the week is still the Los Angeles one.
        const sundays = make({ cron: '0 23 * * 0', timezone: 'America/Los_Angeles', everyWeeks: 2, weeksFrom: '2026-11-01' })
        expect(runsBetween(sundays, '2026-10-20T00:00:00.000Z', '2026-11-30T00:00:00.000Z')).toEqual(['2026-11-02T07:00:00.000Z', '2026-11-16T07:00:00.000Z'])
    })

    it('runs one week out of three', () => {
        const third = make({ cron: '30 8 * * 3', timezone: 'UTC', everyWeeks: 3, weeksFrom: '2026-12-02' })
        expect(runsBetween(third, '2026-12-01T00:00:00.000Z', '2027-01-20T00:00:00.000Z')).toEqual(['2026-12-02T08:30:00.000Z', '2026-12-23T08:30:00.000Z', '2027-01-13T08:30:00.000Z'])
    })

    it('skips whole weeks of a cron that fires every half hour', () => {
        const often = make({ cron: '*/30 * * * *', timezone: 'UTC', everyWeeks: 2, weeksFrom: '2026-11-02' })
        expect(nextRunAt(often, new Date('2026-11-09T10:00:00.000Z'))).toBe('2026-11-16T00:00:00.000Z')
    })

    it('opens its weeks on the day of the next run', () => {
        // Wednesday 2026-12-02: "every other Monday" starts next Monday.
        expect(firstWeekOf({ cron: '0 9 * * 1', timezone: 'Europe/Paris', everyWeeks: 2, weeksFrom: null }, new Date('2026-12-02T10:00:00.000Z'))).toBe('2026-12-07')
    })

    it('tells the model its cadence', () => {
        expect(scheduleTimingText(mondays)).toBe('cron 0 9 * * 1 in Europe/Paris, every 2 weeks, from the week of 2026-10-19')
    })

    it('refuses a cadence it cannot keep', () => {
        expect(weeksRefusal({ everyWeeks: 2 }, true)).toBeNull()
        expect(weeksRefusal({ everyWeeks: 1 }, false)).toBeNull()
        expect(weeksRefusal({ everyWeeks: 0 }, true)).toMatch(/whole number/)
        expect(weeksRefusal({ everyWeeks: 53 }, true)).toMatch(/whole number/)
        expect(weeksRefusal({ everyWeeks: 2, weeksFrom: '2026-02-30' }, true)).toMatch(/Invalid weeksFrom/)
        expect(weeksRefusal({ everyWeeks: 2 }, false)).toMatch(/goes with a cron/)
    })
})
