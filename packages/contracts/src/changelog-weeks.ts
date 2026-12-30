import type { ChangelogLevel } from './changelog-level.js'
import { DAY_MS } from './durations.js'

export type ChangelogWeek<Entry> = { start: string; highlights: Entry[]; improvements: Entry[]; fixes: Entry[] }

type DateOf<Entry> = (entry: Entry) => string

// Weeks start on Monday, in UTC: every reader sees the same ones, whatever their zone.
function weekStartOf(publishedAt: string): string {
    const day = new Date(publishedAt)
    const midnight = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate())
    return new Date(midnight - ((day.getUTCDay() + 6) % 7) * DAY_MS).toISOString()
}

export const changelogWeekEnd = (start: string): Date => new Date(Date.parse(start) + 6 * DAY_MS)

// The entries come newest first, so the weeks do too.
export function groupChangelogByWeek<Entry extends { level: ChangelogLevel }>(entries: readonly Entry[], publishedAtOf: DateOf<Entry>): ChangelogWeek<Entry>[] {
    const weeks = new Map<string, ChangelogWeek<Entry>>()
    for (const entry of entries) {
        const start = weekStartOf(publishedAtOf(entry))
        const week = weeks.get(start) ?? { start, highlights: [], improvements: [], fixes: [] }
        weeks.set(start, week)
        if (entry.level === 'highlight') week.highlights.push(entry)
        else if (entry.level === 'improvement') week.improvements.push(entry)
        else week.fixes.push(entry)
    }
    return [...weeks.values()]
}

// A read of one row past the cap may have cut the oldest week: it is dropped rather than shown half
// listed. The entries come newest first.
export function capChangelogWeeks<Entry>(entries: Entry[], cap: number, publishedAtOf: DateOf<Entry>): Entry[] {
    const last = entries.at(-1)
    if (!last || entries.length <= cap) return entries
    const oldest = weekStartOf(publishedAtOf(last))
    return entries.filter(entry => weekStartOf(publishedAtOf(entry)) !== oldest)
}
