import type { ReferralView } from '@rerun/contracts'

import { getLocalParts, zonedWallTimeToInstant } from '@/lib/experts/schedule/window'

// The graph of the profile holds this many Monday-started weeks, the current one last.
const YEAR_WEEKS = 53

const DAY_MS = 86_400_000

// One day of the graph. `runs`: what the coworkers of the workspace started that day, in its time
// zone. `here`: the person had the app open on the workspace that day.
export type ActivityDay = { date: string; runs: number; here: boolean }

export type AccountCrewMember = { id: string; name: string; runs: number }

export type AccountYear = {
    days: ActivityDay[]
    runs: number
    hoursWorked: number
    activeDays: number
    currentStreak: number
    longestStreak: number
    // The coworkers who did the most runs over the weeks of the graph, the busiest first.
    crew: AccountCrewMember[]
}

// GET /api/account/year: the person's year on the current workspace, null without a machine that
// counts its runs, and their referral link where the workspace can refer a friend. `cardLink` is that
// link as the card shares it: its preview shows the card.
export type AccountYearView = { year: AccountYear | null; referral: ReferralView | null; cardLink: string | null }

const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10)

// The days of the graph in the workspace's zone: from the Monday 52 weeks before this one to today,
// and the instant its first day starts, as the engine is asked from.
export function graphWindow(timezone: string, now: Date = new Date()): { dates: string[]; from: string } {
    const today = getLocalParts(now, timezone)
    const todayUtc = Date.UTC(today.year, today.month - 1, today.day)
    const weekday = (new Date(todayUtc).getUTCDay() + 6) % 7
    const start = todayUtc - ((YEAR_WEEKS - 1) * 7 + weekday) * DAY_MS
    const dates: string[] = []
    for (let time = start; time <= todayUtc; time += DAY_MS) dates.push(isoDay(time))
    const first = new Date(start)
    return { dates, from: zonedWallTimeToInstant(first.getUTCFullYear(), first.getUTCMonth() + 1, first.getUTCDate(), 0, 0, timezone).toISOString() }
}

// Today's streak only counts once today is over: a person who has not opened the app yet today keeps
// yesterday's.
export function streaks(days: ActivityDay[]): { current: number; longest: number } {
    let longest = 0
    let running = 0
    for (const day of days) {
        running = day.here ? running + 1 : 0
        longest = Math.max(longest, running)
    }
    const today = days.at(-1)
    const current = today && !today.here ? streakEndingAt(days, days.length - 2) : running
    return { current, longest }
}

function streakEndingAt(days: ActivityDay[], index: number) {
    let count = 0
    for (let at = index; at >= 0 && days[at].here; at -= 1) count += 1
    return count
}

// The graph's days, a column per Monday-started week.
export function weekColumns(days: ActivityDay[]): ActivityDay[][] {
    return Array.from({ length: Math.ceil(days.length / 7) }, (_, index) => days.slice(index * 7, index * 7 + 7))
}

export const ACTIVITY_LEVELS = 4

// The shade of a day, 0 (no run) to ACTIVITY_LEVELS, against the busiest day of the graph: a small
// workspace fills its graph as much as a busy one.
export function activityLevel(runs: number, busiest: number): number {
    if (runs <= 0 || busiest <= 0) return 0
    return Math.min(ACTIVITY_LEVELS, Math.ceil((runs / busiest) * ACTIVITY_LEVELS))
}
