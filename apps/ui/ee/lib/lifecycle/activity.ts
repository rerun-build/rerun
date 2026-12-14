// How much a paying customer comes back, read off the days they had the web app open on their
// workspace or the mobile app open (`LifecycleSnapshot.activeDays`, `YYYY-MM-DD` in UTC).
const DAY_MS = 24 * 60 * 60_000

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

// Coming back much less than before: the active days of the last week under half the weekly average
// of the three weeks before it. Someone who was not coming back before has nothing to drop from.
export function isUsageDropping(activeDays: ReadonlySet<string>, now: Date): boolean {
    const lastWeek = activeDaysBetween(activeDays, now, 0, 7)
    const weeklyBefore = activeDaysBetween(activeDays, now, 7, 28) / 3
    return weeklyBefore > 0 && lastWeek < weeklyBefore / 2
}
