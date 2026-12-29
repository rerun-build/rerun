import { describe, expect, it } from 'vitest'

import { changeSchedule, nextRunOf, onceFrom, readTiming, runAtIso, sameTiming, timingOf, toggleWeekday, writeTiming, type RoutineTiming } from './routine-timing.js'

const PARIS = 'Europe/Paris'
// A Tuesday, 15:00 in Paris.
const NOW = new Date('2026-12-29T14:00:00.000Z')
const cron = (value: string, everyWeeks: number | null = null, weeksFrom?: string): RoutineTiming => ({ mode: 'cron', cron: value, everyWeeks, ...(weeksFrom && { weeksFrom }) })
const once = (runAtLocal: string): RoutineTiming => ({ mode: 'runAt', runAtLocal })

describe('readTiming and writeTiming', () => {
    it('writes back every timing the controls read', () => {
        for (const timing of [cron('15 * * * *'), cron('30 8 * * *'), cron('0 9 * * 1-5'), cron('0 9 * * 1,3,5'), cron('0 17 * * 0'), cron('0 9 1 * *'), cron('0 9 * * 1', 2), cron('0 9 * * *', 3), cron('0 9 * * 1', 2, '2027-01-11'), once('2027-01-04T15:00')]) {
            const manual = readTiming(timing)
            expect(manual.kind, JSON.stringify(timing)).not.toBe('custom')
            expect(writeTiming(manual)).toEqual(timing)
        }
    })

    it('reads the other ways to write a day', () => {
        expect(readTiming(cron('0 9 * * 7')).days).toEqual([0])
        expect(readTiming(cron('0 9 * * 5-7')).days).toEqual([5, 6, 0])
    })

    it('keeps as it is a cron the controls cannot write', () => {
        for (const value of ['*/10 * * * *', '0 9-17 * * *', '0 9,12 * * *', '0 9 * 1 *', '0 9 1 * 1', '75 9 * * *', '0 24 * * *', '0 9 0 * *', '0 9 * * MON', 'nonsense', '']) {
            const manual = readTiming(cron(value))
            expect(manual.kind, value).toBe('custom')
            expect(writeTiming(manual)).toEqual(cron(value))
        }
    })

    it('keeps the weeks of a cron the controls cannot write, until another rhythm is picked', () => {
        for (const value of ['0 9,12 * * 1', '*/10 * * * *', '0 9 1 * *', 'nonsense']) {
            const manual = readTiming(cron(value, 2, '2026-12-28'))
            expect(manual.kind, value).toBe('custom')
            expect(writeTiming(manual)).toEqual(cron(value, 2, '2026-12-28'))
        }
        const custom = readTiming(cron('0 9,12 * * 1', 2, '2026-12-28'))
        expect(nextRunOf(writeTiming(custom), PARIS, NOW)?.toISOString()).toBe('2027-01-11T08:00:00.000Z')
        expect(writeTiming(changeSchedule(custom, { kind: 'daily', everyWeeks: 1 }))).toEqual(cron('0 9 * * *'))
        expect(writeTiming(changeSchedule(custom, { kind: 'custom', cron: '*/10 * * * *', everyWeeks: 1 }))).toEqual(cron('*/10 * * * *'))
    })

    it('forgets the first week with the number of weeks, and only then', () => {
        const fortnight = readTiming(cron('0 9 * * 1', 2, '2027-01-11'))
        expect(writeTiming(changeSchedule(fortnight, { days: [2] }))).toEqual(cron('0 9 * * 2', 2, '2027-01-11'))
        expect(writeTiming(changeSchedule(fortnight, { everyWeeks: 3 }))).toEqual(cron('0 9 * * 1', 3))
    })
})

describe('a one-off', () => {
    it("is read and written on the clock of the routine's zone", () => {
        const timing = timingOf({ cron: null, runAt: '2027-01-04T14:00:00.000Z' }, 'America/New_York')
        expect(timing).toEqual(once('2027-01-04T09:00'))
        expect(runAtIso('2027-01-04T09:00', 'America/New_York')).toBe('2027-01-04T14:00:00.000Z')
        expect(runAtIso('2027-07-04T09:00', PARIS)).toBe('2027-07-04T07:00:00.000Z')
        expect(runAtIso('2020-01-04T09:00', PARIS)).toBe('2020-01-04T08:00:00.000Z')
    })

    it('names an instant around a change of clock', () => {
        expect(runAtIso('2027-03-28T03:30', PARIS)).toBe('2027-03-28T01:30:00.000Z')
        expect(runAtIso('2027-03-28T02:30', PARIS)).not.toBeNull()
        expect(runAtIso('2027-10-31T04:00', PARIS)).toBe('2027-10-31T03:00:00.000Z')
    })

    it('has no next run once its time has passed', () => {
        expect(nextRunOf(once('2026-12-29T15:01'), PARIS, NOW)?.toISOString()).toBe('2026-12-29T14:01:00.000Z')
        expect(nextRunOf(once('2026-12-29T14:59'), PARIS, NOW)).toBeNull()
        expect(runAtIso('T', PARIS)).toBeNull()
    })
})

describe('nextRunOf', () => {
    it('reads the cron in its zone', () => {
        expect(nextRunOf(cron('0 8 * * *'), PARIS, NOW)?.toISOString()).toBe('2026-12-30T07:00:00.000Z')
        expect(nextRunOf(cron('nonsense'), PARIS, NOW)).toBeNull()
    })

    it('starts a new cadence on the week of its next run, like the engine', () => {
        expect(nextRunOf(cron('0 9 * * 1', 2), PARIS, NOW)?.toISOString()).toBe('2027-01-04T08:00:00.000Z')
    })

    it('keeps the weeks of a routine that keeps its cadence', () => {
        const saved = { everyWeeks: 2, weeksFrom: '2026-12-28' }
        expect(nextRunOf(cron('0 9 * * 1', 2), PARIS, NOW, saved)?.toISOString()).toBe('2027-01-11T08:00:00.000Z')
        expect(nextRunOf(cron('0 9 * * 1', 3), PARIS, NOW, saved)?.toISOString()).toBe('2027-01-04T08:00:00.000Z')
        expect(nextRunOf(cron('0 9 * * 1', 2, '2027-01-18'), PARIS, NOW, saved)?.toISOString()).toBe('2027-01-18T08:00:00.000Z')
    })
})

describe('onceFrom', () => {
    it('starts from the next run', () => {
        const daily = cron('0 8 * * *')
        expect(writeTiming(onceFrom(readTiming(daily), PARIS, NOW, nextRunOf(daily, PARIS, NOW)))).toEqual(once('2026-12-30T08:00'))
    })

    it('goes back to the date picked before, while it is still to come', () => {
        const picked = readTiming(once('2027-01-04T15:00'))
        const weekly = changeSchedule(picked, { kind: 'weekly' })
        expect(writeTiming(onceFrom(weekly, PARIS, NOW, nextRunOf(writeTiming(weekly), PARIS, NOW)))).toEqual(once('2027-01-04T15:00'))
    })
})

it('adds and removes a day, Monday first, and keeps the last one', () => {
    expect(toggleWeekday([0, 3], 1)).toEqual([1, 3, 0])
    expect(toggleWeekday([1, 3, 0], 3)).toEqual([1, 0])
    expect(toggleWeekday([1], 1)).toBeNull()
})

it('tells the same timing from another', () => {
    expect(sameTiming(cron('0 9 * * 1', 2), cron('0 9 * * 1', 2))).toBe(true)
    expect(sameTiming(cron('0 9 * * 1', 2), cron('0 9 * * 1'))).toBe(false)
    expect(sameTiming(once('2027-01-04T15:00'), cron('0 9 * * 1'))).toBe(false)
})
