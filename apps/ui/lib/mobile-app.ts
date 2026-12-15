import type { MobileOs } from '@rerun/contracts'

import { landingUrl } from '@/lib/site'

// The landing's redirect a phone opens from the QR code: it goes straight on to its own store.
export const MOBILE_APP_QR_URL = landingUrl('/app')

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
