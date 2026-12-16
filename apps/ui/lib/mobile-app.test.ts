import { MOBILE_APP_SNOOZE_DAYS, MOBILE_STORE_URLS, mobileAppSnoozed, RERUN_BRAND } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { MOBILE_APP_QR_URL, mobileAppsOf, nudgeSnooze, nudgeSnoozedUntil } from './mobile-app'

const NOW = new Date('2026-12-15T10:00:00.000Z')

describe('the snooze of the mobile app offer', () => {
    it('puts the offer away for a week', () => {
        const until = nudgeSnoozedUntil(nudgeSnooze(NOW))
        expect(until).toBe('2026-12-22T10:00:00.000Z')
        expect(MOBILE_APP_SNOOZE_DAYS).toBe(7)
    })

    it('holds until its end, then lets the offer back', () => {
        const until = nudgeSnoozedUntil(nudgeSnooze(NOW))
        expect(mobileAppSnoozed(until, NOW.getTime() + 6 * 86_400_000)).toBe(true)
        expect(mobileAppSnoozed(until, NOW.getTime() + 7 * 86_400_000)).toBe(false)
        expect(mobileAppSnoozed(null, NOW.getTime())).toBe(false)
    })

    it('reads nothing out of an account that never put it away, or holds something else', () => {
        expect(nudgeSnoozedUntil(undefined)).toBeNull()
        expect(nudgeSnoozedUntil({ two_step: true })).toBeNull()
        expect(nudgeSnoozedUntil({ mobile_app_nudge_until: 'soon' })).toBeNull()
        expect(nudgeSnoozedUntil({ mobile_app_nudge_until: 42 })).toBeNull()
    })
})

describe('the phone apps a brand offers', () => {
    const agency = { ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys', appUrl: 'https://app.nordlys.test' }

    it('are Rerun’s on Rerun’s brand', () => {
        expect(mobileAppsOf(RERUN_BRAND, null)).toEqual({ qrUrl: MOBILE_APP_QR_URL, stores: MOBILE_STORE_URLS })
    })

    it('are an organization’s once one is published, through /app on its address', () => {
        expect(mobileAppsOf(agency, 'https://elsewhere.test')).toBeNull()
        expect(mobileAppsOf({ ...agency, stores: { ios: 'https://apps.apple.com/app/nordlys', android: null } }, 'https://elsewhere.test')).toEqual({ qrUrl: 'https://app.nordlys.test/app', stores: { ios: 'https://apps.apple.com/app/nordlys' } })
        expect(mobileAppsOf({ ...agency, appUrl: null, stores: { ios: null, android: 'https://play.google.com/store/apps/details?id=no.nordlys' } }, 'https://localhost:3000')?.qrUrl).toBe('https://localhost:3000/app')
    })

    it('are offered on a phone only when that phone’s own store has one', () => {
        const androidOnly = { ...agency, stores: { ios: null, android: 'https://play.google.com/store/apps/details?id=no.nordlys' } }
        expect(mobileAppsOf(androidOnly, null, 'ios')).toBeNull()
        expect(mobileAppsOf(androidOnly, null, 'android')?.stores).toEqual({ android: 'https://play.google.com/store/apps/details?id=no.nordlys' })
        expect(mobileAppsOf(RERUN_BRAND, null, 'ios')?.stores).toEqual(MOBILE_STORE_URLS)
    })
})
