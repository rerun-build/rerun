import { DAY_MS } from '@rerun/contracts'

// Closing a card of the board's corner (the mobile app's, Discord's) puts it away for this long, then it
// comes back, as many times as it is closed.
const CORNER_CARD_SNOOZE_DAYS = 14

export function cornerCardSnoozeUntil(now: Date): string {
    return new Date(now.getTime() + CORNER_CARD_SNOOZE_DAYS * DAY_MS).toISOString()
}
