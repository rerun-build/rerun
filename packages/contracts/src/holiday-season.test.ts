import { describe, expect, it } from 'vitest'

import { isHolidaySeason } from './holiday-season.js'

describe('isHolidaySeason', () => {
    it('runs from the 1st of December to the 6th of January, both included, every year', () => {
        expect(isHolidaySeason(new Date(2026, 10, 30, 23, 59))).toBe(false)
        expect(isHolidaySeason(new Date(2026, 11, 1, 0, 0))).toBe(true)
        expect(isHolidaySeason(new Date(2026, 11, 31))).toBe(true)
        expect(isHolidaySeason(new Date(2027, 0, 6, 23, 59))).toBe(true)
        expect(isHolidaySeason(new Date(2027, 0, 7, 0, 0))).toBe(false)
        expect(isHolidaySeason(new Date(2027, 6, 14))).toBe(false)
    })
})
