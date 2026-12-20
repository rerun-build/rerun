import { describe, expect, it } from 'vitest'

import { CHECKIN_POINT_MAX, CHECKIN_POINTS_MAX, checkinPointsOf } from './foreman.js'

describe('checkinPointsOf', () => {
    it('reads the points a check-in announced', () => {
        expect(checkinPointsOf({ checkin: { reason: 'pulse', points: ['Three nights in a row', ' Its Stripe sign-in expired '] } })).toEqual(['Three nights in a row', 'Its Stripe sign-in expired'])
    })

    it('has none from an engine older than them, or from a list it cannot trust', () => {
        expect(checkinPointsOf({ checkin: { reason: 'pulse' } })).toEqual([])
        expect(checkinPointsOf(null)).toEqual([])
        expect(checkinPointsOf({ checkin: { points: 'one line' } })).toEqual([])
        expect(checkinPointsOf({ checkin: { points: Array.from({ length: CHECKIN_POINTS_MAX + 1 }, (_, i) => `Point ${i}`) } })).toEqual([])
        expect(checkinPointsOf({ checkin: { points: ['x'.repeat(CHECKIN_POINT_MAX + 1)] } })).toEqual([])
    })
})
