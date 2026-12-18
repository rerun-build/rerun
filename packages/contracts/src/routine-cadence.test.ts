import { describe, expect, it } from 'vitest'

import { cronOfCadence, routineCadence, type RoutineCadence } from './routine-cadence.js'

describe('routineCadence', () => {
    it('reads the five rhythms a phone edits', () => {
        expect(routineCadence('*/10 * * * *')?.rhythm).toBe('every10min')
        expect(routineCadence('15 * * * *')).toMatchObject({ rhythm: 'hourly', minute: 15 })
        expect(routineCadence('30 8 * * *')).toMatchObject({ rhythm: 'daily', hour: 8, minute: 30 })
        expect(routineCadence('0 9 * * 1-5')).toMatchObject({ rhythm: 'weekdays', hour: 9, minute: 0 })
        expect(routineCadence('0 17 * * 5')).toMatchObject({ rhythm: 'weekly', hour: 17, minute: 0, day: 5 })
        expect(routineCadence('0 17 * * 7')).toMatchObject({ rhythm: 'weekly', day: 0 })
    })

    it('leaves to the web every cron it cannot write back', () => {
        for (const cron of ['0 9 1 * *', '0 9 * * 1,3', '*/5 * * * *', '0 9-17 * * *', '0 9 * 1 *', 'nonsense', '']) expect(routineCadence(cron), cron).toBeNull()
        expect(routineCadence(null)).toBeNull()
        expect(routineCadence('0 9 * * 1', 2)).toBeNull()
    })

    it('writes back the cron it read', () => {
        for (const cron of ['*/10 * * * *', '15 * * * *', '30 8 * * *', '0 9 * * 1-5', '0 17 * * 5']) expect(cronOfCadence(routineCadence(cron) as RoutineCadence)).toBe(cron)
    })

    it('keeps the time when the rhythm changes', () => {
        const daily = routineCadence('30 8 * * *') as RoutineCadence
        expect(cronOfCadence({ ...daily, rhythm: 'weekly', day: 2 })).toBe('30 8 * * 2')
        expect(cronOfCadence({ ...daily, rhythm: 'weekdays' })).toBe('30 8 * * 1-5')
    })
})
