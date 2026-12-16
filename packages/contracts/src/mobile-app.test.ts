import { describe, expect, it } from 'vitest'
import { detectMobileOs, iosStoreForTimeZone, mobileAppSnoozed, mobileAppSnoozeUntil, MOBILE_STORE_URLS, mobileStoreUrl, TESTFLIGHT_URL } from './mobile-app.js'

describe('detectMobileOs', () => {
    it.each([
        ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', 'ios'],
        ['Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', 'ios'],
        ['Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36', 'android'],
        ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', null],
        ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', null],
        ['', null],
    ])('reads %s as %s', (userAgent, os) => {
        expect(detectMobileOs(userAgent)).toBe(os)
    })
})

describe('iosStoreForTimeZone', () => {
    it.each(['Europe/Paris', 'Europe/Berlin', 'Atlantic/Canary', 'Indian/Reunion', 'Europe/Vaduz', 'Asia/Shanghai'])('offers TestFlight in %s', timeZone => {
        expect(iosStoreForTimeZone(timeZone)).toBe('testFlight')
    })

    it.each(['Europe/London', 'Europe/Oslo', 'Europe/Zurich', 'Europe/Istanbul', 'America/New_York', 'Asia/Hong_Kong', '', null, undefined])('keeps the App Store in %s', timeZone => {
        expect(iosStoreForTimeZone(timeZone)).toBe('appStore')
    })
})

describe('mobileStoreUrl', () => {
    it('opens TestFlight on iOS only where the App Store does not list the app', () => {
        expect(mobileStoreUrl('ios', 'testFlight')).toBe(TESTFLIGHT_URL)
        expect(mobileStoreUrl('ios', 'appStore')).toBe(MOBILE_STORE_URLS.ios)
        expect(mobileStoreUrl('ios')).toBe(MOBILE_STORE_URLS.ios)
        expect(mobileStoreUrl('android', 'testFlight')).toBe(MOBILE_STORE_URLS.android)
    })
})

describe('the snooze of an offer of the mobile app', () => {
    const now = new Date('2026-12-16T12:00:00Z')

    it('puts the offer away for a week', () => {
        const until = mobileAppSnoozeUntil(now)
        expect(until).toBe('2026-12-23T12:00:00.000Z')
        expect(mobileAppSnoozed(until, now.getTime() + 6 * 86_400_000)).toBe(true)
        expect(mobileAppSnoozed(until, now.getTime() + 7 * 86_400_000)).toBe(false)
    })

    it('lets the offer show when nothing or garbage is stored', () => {
        expect(mobileAppSnoozed(null, now.getTime())).toBe(false)
        expect(mobileAppSnoozed('soon', now.getTime())).toBe(false)
    })
})
