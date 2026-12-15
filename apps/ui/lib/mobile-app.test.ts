import { describe, expect, it } from 'vitest'

import { MOBILE_APP_NUDGE_SNOOZE_DAYS, nudgeSnooze, nudgeSnoozed, nudgeSnoozedUntil } from './mobile-app'

const NOW = new Date('2026-12-15T10:00:00.000Z')

describe('the snooze of the mobile app offer', () => {
    it('puts the offer away for a week', () => {
        const until = nudgeSnoozedUntil(nudgeSnooze(NOW))
        expect(until).toBe('2026-12-22T10:00:00.000Z')
        expect(MOBILE_APP_NUDGE_SNOOZE_DAYS).toBe(7)
    })

    it('holds until its end, then lets the offer back', () => {
        const until = nudgeSnoozedUntil(nudgeSnooze(NOW))
        expect(nudgeSnoozed(until, NOW.getTime() + 6 * 86_400_000)).toBe(true)
        expect(nudgeSnoozed(until, NOW.getTime() + 7 * 86_400_000)).toBe(false)
        expect(nudgeSnoozed(null, NOW.getTime())).toBe(false)
    })

    it('reads nothing out of an account that never put it away, or holds something else', () => {
        expect(nudgeSnoozedUntil(undefined)).toBeNull()
        expect(nudgeSnoozedUntil({ two_step: true })).toBeNull()
        expect(nudgeSnoozedUntil({ mobile_app_nudge_until: 'soon' })).toBeNull()
        expect(nudgeSnoozedUntil({ mobile_app_nudge_until: 42 })).toBeNull()
    })
})
