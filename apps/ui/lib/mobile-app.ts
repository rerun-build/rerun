import { isWhiteLabel, MOBILE_STORE_URLS, type Brand, type MobileOs } from '@rerun/contracts'

import { landingUrl } from '@/lib/site'

// The redirect a phone opens from the QR code, on the landing or an organization's address: it goes
// straight on to its own store.
export const MOBILE_APP_PATH = '/app'
export const MOBILE_APP_QR_URL = landingUrl(MOBILE_APP_PATH)

// The phone apps a brand offers: the QR code a phone opens, and the store of each app.
export type MobileApps = { qrUrl: string; stores: Partial<Record<MobileOs, string>> }

// Rerun's apps, or an organization's once one of them is published (RER-1254): its QR code opens /app
// on its own address, which sends a phone on to its store. `origin`: the address the page is served on,
// for an organization that has no address of its own. `os`: the phone the page is open on, which is
// offered its own store only.
export function mobileAppsOf(brand: Brand, origin: string | null, os: MobileOs | null = null): MobileApps | null {
    if (!isWhiteLabel(brand)) return { qrUrl: MOBILE_APP_QR_URL, stores: MOBILE_STORE_URLS }
    const stores: Partial<Record<MobileOs, string>> = {}
    if (brand.stores.ios) stores.ios = brand.stores.ios
    if (brand.stores.android) stores.android = brand.stores.android
    const address = brand.appUrl ?? origin
    if (!address || (os ? !stores[os] : !stores.ios && !stores.android)) return null
    return { qrUrl: `${address}${MOBILE_APP_PATH}`, stores }
}

// Where the app is shown: a computer gets the QR code, a phone gets its own store only.
export type MobileAppDevice = 'desktop' | MobileOs

// Closing the board's card, or opening the app from it, puts the offer away for this long.
export const MOBILE_APP_NUDGE_SNOOZE_DAYS = 7
const MOBILE_APP_NUDGE_SNOOZE_KEY = 'mobile_app_nudge_until'

export type MobileAppNudgeState = { usedApp: boolean; snoozedUntil: string | null }

export function nudgeSnoozedUntil(appMetadata: Record<string, unknown> | undefined): string | null {
    const value = appMetadata?.[MOBILE_APP_NUDGE_SNOOZE_KEY]
    return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null
}

export function nudgeSnooze(now: Date): Record<typeof MOBILE_APP_NUDGE_SNOOZE_KEY, string> {
    return { [MOBILE_APP_NUDGE_SNOOZE_KEY]: new Date(now.getTime() + MOBILE_APP_NUDGE_SNOOZE_DAYS * 86_400_000).toISOString() }
}

export function nudgeSnoozed(snoozedUntil: string | null, now: number): boolean {
    return snoozedUntil !== null && Date.parse(snoozedUntil) > now
}
