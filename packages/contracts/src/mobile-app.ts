import { EU_TIME_ZONES } from './eu-time-zones.js'

export type MobileOs = 'ios' | 'android'

export const MOBILE_APP_PACKAGE_ID = 'build.rerun.app'

// The pages of the mobile app on its stores, opened by the web app, the landing and the app itself.
export const MOBILE_STORE_URLS: Record<MobileOs, string> = {
    ios: 'https://apps.apple.com/app/id6825274993',
    android: `https://play.google.com/store/apps/details?id=${MOBILE_APP_PACKAGE_ID}`,
}

// The public link of the external TestFlight group, which every production build reaches.
export const TESTFLIGHT_URL = 'https://testflight.apple.com/join/EtjQEdUu'

export type IosStore = 'appStore' | 'testFlight'

// Where the App Store does not list the app (measured on 16/12/2026: the EU, Liechtenstein and
// China), guessed from the device's time zone. The micro-states and territories that buy on an EU
// storefront are in too: TestFlight opens everywhere, so a doubt goes its way.
export const APP_STORE_UNLISTED_TIME_ZONES = [
    ...EU_TIME_ZONES,
    'Atlantic/Faroe',
    'Europe/Andorra',
    'Europe/Monaco',
    'Europe/San_Marino',
    'Europe/Vaduz',
    'Europe/Vatican',
    'Asia/Shanghai',
    'Asia/Urumqi',
]

// An unknown time zone keeps the App Store, where the app is listed for most of the world.
export function iosStoreForTimeZone(timeZone?: string | null): IosStore {
    return timeZone && APP_STORE_UNLISTED_TIME_ZONES.includes(timeZone) ? 'testFlight' : 'appStore'
}

export function mobileStoreUrl(os: MobileOs, iosStore: IosStore = 'appStore'): string {
    return os === 'ios' && iosStore === 'testFlight' ? TESTFLIGHT_URL : MOBILE_STORE_URLS[os]
}

// Closing an offer of the mobile app (the board's card, the install banner of a phone's browser), or
// opening the app from it, puts that offer away for this long.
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
