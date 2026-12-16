import { describe, expect, it } from 'vitest'

import { consentRequiredForTimeZone, EEA_UK_TIME_ZONES } from './consent.js'

describe('EEA_UK_TIME_ZONES', () => {
    it('lists every zone once', () => {
        expect(new Set(EEA_UK_TIME_ZONES).size).toBe(EEA_UK_TIME_ZONES.length)
        expect(EEA_UK_TIME_ZONES).toHaveLength(56)
    })

    it.each(['Europe/Paris', 'Atlantic/Canary', 'Indian/Reunion', 'Europe/London', 'Europe/Oslo', 'Europe/Vaduz'])('owes a banner in %s', timeZone => {
        expect(consentRequiredForTimeZone(timeZone)).toBe(true)
    })

    it.each(['Europe/Zurich', 'Europe/Moscow', 'America/New_York'])('owes none in %s', timeZone => {
        expect(consentRequiredForTimeZone(timeZone)).toBe(false)
    })
})
