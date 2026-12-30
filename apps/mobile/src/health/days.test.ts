import { healthDaySchema } from '@rerun/contracts'

import { lastDays, localDay, sleepByDay, toHealthDays, workoutName } from './days'

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute)
const span = (start: Date, end: Date) => ({ start, end })

describe('lastDays', () => {
    it('counts back from today, midnight to midnight', () => {
        const days = lastDays(3, at(29, 14, 20))
        expect(days.map(localDay)).toEqual(['2026-12-27', '2026-12-28', '2026-12-29'])
        expect(days.every(day => day.getHours() === 0 && day.getMinutes() === 0)).toBe(true)
    })

    it('crosses a month without a hole', () => {
        expect(lastDays(3, new Date(2027, 0, 1, 9)).map(localDay)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01'])
    })
})

describe('sleepByDay', () => {
    it('files a night under the day the person woke up, without the time spent awake', () => {
        const nights = sleepByDay([span(at(28, 23, 0), at(29, 2, 0)), span(at(29, 2, 30), at(29, 7, 0))])
        expect([...nights]).toEqual([['2026-12-29', { minutes: 450, start: '2026-12-28T23:00', end: '2026-12-29T07:00' }]])
    })

    it('counts a night measured by the phone and the watch once', () => {
        const nights = sleepByDay([span(at(28, 23, 0), at(29, 7, 0)), span(at(28, 23, 30), at(29, 6, 30))])
        expect(nights.get('2026-12-29')?.minutes).toBe(480)
    })

    it('leaves a nap out of the night of the same day', () => {
        const nights = sleepByDay([span(at(28, 23, 0), at(29, 7, 0)), span(at(29, 14, 0), at(29, 14, 40))])
        expect(nights.get('2026-12-29')).toEqual({ minutes: 480, start: '2026-12-28T23:00', end: '2026-12-29T07:00' })
    })
})

describe('toHealthDays', () => {
    const days = lastDays(2, at(29, 12))

    it('tells a day without a measure from a day at zero', () => {
        const [before, today] = toHealthDays(days, { steps: new Map([['2026-12-29', 0]]), heart: new Map([['2026-12-29', { average: 0, min: 0, max: 0 }]]) })
        expect(before).toEqual({ date: '2026-12-28', steps: null, sleep: null, heart: null, workouts: [] })
        expect(today).toMatchObject({ steps: 0, heart: null })
    })

    it('always gives what the hub accepts', () => {
        const sent = toHealthDays(days, {
            steps: new Map([['2026-12-29', 8412.6]]),
            asleep: [span(at(28, 23), at(29, 7))],
            heart: new Map([['2026-12-29', { resting: 53.7, average: 71.2, min: 48, max: 164 }]]),
            workouts: Array.from({ length: 30 }, (_, index) => ({ type: 'running', start: at(29, 8, index), minutes: 12.4 })),
        })
        for (const day of sent) expect(healthDaySchema.parse(day)).toEqual(day)
        expect(sent[1]).toMatchObject({ steps: 8413, heart: { resting: 54, average: 71, min: 48, max: 164 } })
        expect(sent[1]!.workouts).toHaveLength(20)
    })
})

it('names a workout in words, from either phone', () => {
    expect(workoutName('HIGH_INTENSITY_INTERVAL_TRAINING')).toBe('high intensity interval training')
    expect(workoutName('traditionalStrengthTraining')).toBe('traditional strength training')
    expect(workoutName(undefined)).toBe('workout')
})
