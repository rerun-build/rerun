// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'

import { phoneInBrowser, readAppInstallBannerSnoozed, snoozeAppInstallBanner } from './use-app-install-banner'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'

describe('phoneInBrowser', () => {
    it('finds the phone of a mobile browser', () => {
        expect(phoneInBrowser({ userAgent: IPHONE, maxTouchPoints: 5, insideNativeApp: false })).toBe('ios')
        expect(phoneInBrowser({ userAgent: ANDROID, maxTouchPoints: 5, insideNativeApp: false })).toBe('android')
    })

    it('takes a touch screen Mac for the iPad it is', () => {
        expect(phoneInBrowser({ userAgent: MAC, maxTouchPoints: 5, insideNativeApp: false })).toBe('ios')
        expect(phoneInBrowser({ userAgent: MAC, maxTouchPoints: 0, insideNativeApp: false })).toBeNull()
    })

    it('stays out of the mobile app own web views', () => {
        expect(phoneInBrowser({ userAgent: IPHONE, maxTouchPoints: 5, insideNativeApp: true })).toBeNull()
    })
})

describe('the snooze of the install banner', () => {
    it('holds a week in a cookie, then lets the banner back', () => {
        const now = new Date('2026-12-16T12:00:00Z')
        expect(readAppInstallBannerSnoozed(now.getTime())).toBe(false)
        snoozeAppInstallBanner(now)
        expect(document.cookie).toContain('rerun_app_install_banner_until=')
        expect(readAppInstallBannerSnoozed(now.getTime() + 6 * 86_400_000)).toBe(true)
        expect(readAppInstallBannerSnoozed(now.getTime() + 7 * 86_400_000)).toBe(false)
    })
})
