export type MobileOs = 'ios' | 'android'

export const MOBILE_APP_PACKAGE_ID = 'build.rerun.app'

// The pages of the mobile app on its stores, opened by the web app, the landing and the app itself.
export const MOBILE_STORE_URLS: Record<MobileOs, string> = {
    ios: 'https://apps.apple.com/app/id6825274993',
    android: `https://play.google.com/store/apps/details?id=${MOBILE_APP_PACKAGE_ID}`,
}

// Closing the install banner of a phone's browser, or opening the store from it, puts it away for this
// long. The board's card has its own rhythm (`CORNER_CARD_SNOOZE_DAYS` of apps/ui).
export const MOBILE_APP_SNOOZE_DAYS = 7

export function mobileAppSnoozeUntil(now: Date): string {
    return new Date(now.getTime() + MOBILE_APP_SNOOZE_DAYS * 86_400_000).toISOString()
}

// Nothing stored, or something that is not a date, lets the offer show.
export function mobileAppSnoozed(snoozedUntil: string | null, now: number): boolean {
    return snoozedUntil !== null && Date.parse(snoozedUntil) > now
}

export function detectMobileOs(userAgent: string): MobileOs | null {
    if (/Android/i.test(userAgent)) return 'android'
    if (/iPhone|iPad|iPod/i.test(userAgent)) return 'ios'
    return null
}
