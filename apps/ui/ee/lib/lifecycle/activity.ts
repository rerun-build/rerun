import { DAY_MS } from '@rerun/contracts'
// How much a paying customer comes back, read off the days they had the web app open on their
// workspace or the mobile app open (`LifecycleSnapshot.activeDays`, `YYYY-MM-DD` in UTC).
// The days among `daysBack` days ending today (today counting as one) this person was active on.
export function activeDaysWithin(activeDays: ReadonlySet<string>, now: Date, daysBack: number): number {
    return activeDaysBetween(activeDays, now, 0, daysBack)
}

// Active days from `fromDaysAgo` (included, 0 is today) to `toDaysAgo` (excluded).
export function activeDaysBetween(activeDays: ReadonlySet<string>, now: Date, fromDaysAgo: number, toDaysAgo: number): number {
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    let count = 0
    for (const day of activeDays) {
        const daysAgo = Math.round((today - Date.parse(`${day}T00:00:00.000Z`)) / DAY_MS)
        if (daysAgo >= fromDaysAgo && daysAgo < toDaysAgo) count += 1
    }
    return count
}

// Someone has to have come back at least this many days a week to be dropping: a once-a-week visitor
// who skips one week is not.
const USAGE_DROP_MIN_WEEKLY_DAYS = 2

// Coming back much less than before: the active days of the last seven full days under half the
// weekly average of the three weeks before them. Today is left out: the sweep runs in the morning,
// before most people opened the app, and an empty today would count as a missed day.
export function isUsageDropping(activeDays: ReadonlySet<string>, now: Date): boolean {
    const lastWeek = activeDaysBetween(activeDays, now, 1, 8)
    const weeklyBefore = activeDaysBetween(activeDays, now, 8, 29) / 3
    return weeklyBefore >= USAGE_DROP_MIN_WEEKLY_DAYS && lastWeek < weeklyBefore / 2
}
