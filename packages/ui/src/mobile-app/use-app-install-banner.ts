'use client'

import { detectMobileOs, MOBILE_APP_SNOOZE_DAYS, mobileAppSnoozed, mobileAppSnoozeUntil, mobileStoreUrl, readCookie, writeSharedCookie, type MobileOs } from '@rerun/contracts'
import { useState } from 'react'

import { useClientValue } from '../primitives/use-client-value'
import { useIosStore } from '../primitives/use-ios-store'

// On the parent domain: closed on rerun.build, the banner stays away on the web app too, and back.
const SNOOZE_COOKIE = 'rerun_app_install_banner_until'

type Browser = { userAgent: string; maxTouchPoints: number; insideNativeApp: boolean }

// The phone or tablet whose browser shows the page. Never inside the mobile app's own web views, which
// inject `ReactNativeWebView`. An iPad on iPadOS 13+ sends a Mac's user agent: only its touch screen
// tells it apart.
export function phoneInBrowser({ userAgent, maxTouchPoints, insideNativeApp }: Browser): MobileOs | null {
    if (insideNativeApp) return null
    return detectMobileOs(userAgent) ?? (/Macintosh/.test(userAgent) && maxTouchPoints > 1 ? 'ios' : null)
}

function readPhone(): MobileOs | null {
    return phoneInBrowser({ userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints ?? 0, insideNativeApp: 'ReactNativeWebView' in window })
}

export function readAppInstallBannerSnoozed(now: number): boolean {
    return mobileAppSnoozed(readCookie(SNOOZE_COOKIE) ?? null, now)
}

export function snoozeAppInstallBanner(now: Date): void {
    writeSharedCookie(SNOOZE_COOKIE, encodeURIComponent(mobileAppSnoozeUntil(now)), MOBILE_APP_SNOOZE_DAYS * 86_400)
}

// The banner offering the mobile app to someone browsing on a phone: where it leads, and its dismissal,
// kept in the browser for a week. `offer` is the caller's say (no white label). Nothing on the server
// nor during hydration, which cannot know the device.
export function useAppInstallBanner(offer: boolean): { os: MobileOs; href: string; dismiss: () => void } | null {
    const os = useClientValue(readPhone, null)
    const snoozed = useClientValue(() => readAppInstallBannerSnoozed(Date.now()), true)
    const iosStore = useIosStore()
    const [dismissed, setDismissed] = useState(false)

    if (!offer || os === null || snoozed || dismissed) return null

    const dismiss = () => {
        snoozeAppInstallBanner(new Date())
        setDismissed(true)
    }
    return { os, href: mobileStoreUrl(os, iosStore), dismiss }
}
