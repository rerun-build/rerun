import type { CoworkerShareCardId } from '@rerun/contracts'
import type { BuddyLook } from '@rerun/ui/iso-grid'
import { z } from 'zod'

export type { CoworkerShareCardId }

export type CoworkerShareAppCategory = 'support' | 'sales' | 'social' | 'email' | 'finance' | 'dev' | 'data' | 'docs'

export type CoworkerShareApp = { slug: string; name: string; logo: string; calls: number; category: CoworkerShareAppCategory }

// What the hub reads from the engine for one coworker, since its arrival. Numbers only: never a
// conversation, a file nor the name of a customer.
export type CoworkerShareStats = {
    agentId: string
    name: string
    look: BuddyLook
    owner: string
    since: string
    days: number
    runs: number
    hours: number
    pagesRead: number
    words: number
    apps: CoworkerShareApp[]
    // Runs started in each hour of the day, in the workspace's time zone.
    hourly: number[]
    link: string
}

export type CoworkerShareDraft = { stats: CoworkerShareStats; link: string; shared: boolean }

const CATEGORIES = ['support', 'sales', 'social', 'email', 'finance', 'dev', 'data', 'docs'] as const

// The numbers as a public page froze them, read back from the database.
export const coworkerShareStatsSchema = z.object({
    agentId: z.string(),
    name: z.string(),
    look: z.looseObject({ color: z.string().optional() }),
    owner: z.string(),
    since: z.string(),
    days: z.number(),
    runs: z.number(),
    hours: z.number(),
    pagesRead: z.number(),
    words: z.number(),
    apps: z.array(z.object({ slug: z.string(), name: z.string(), logo: z.string(), calls: z.number(), category: z.enum(CATEGORIES) })),
    hourly: z.array(z.number()).length(24),
    link: z.string(),
})

// Below this, a coworker has no story yet: its cards say it is just starting.
const MIN_RUNS = 20
const MIN_DAYS = 7

export type CoworkerJob = 'trial' | 'concierge' | 'closer' | 'community' | 'detective' | 'rightHand' | 'cfo' | 'engineer' | 'analyst' | 'writer' | 'swissKnife'

const CATEGORY_JOB: Record<CoworkerShareAppCategory, CoworkerJob> = {
    support: 'concierge',
    sales: 'closer',
    social: 'community',
    email: 'rightHand',
    finance: 'cfo',
    dev: 'engineer',
    data: 'analyst',
    docs: 'writer',
}
const PAGES_PER_RUN_DETECTIVE = 3
const CATEGORY_SHARE = 0.4
const WORDS_PER_RUN_WRITER = 400

export function isStarting(stats: Pick<CoworkerShareStats, 'runs' | 'days'>) {
    return stats.runs < MIN_RUNS || stats.days < MIN_DAYS
}

// Read from the numbers in a fixed order, never by a language model: the same coworker always gets
// the same job, in every language.
export function jobOf(stats: CoworkerShareStats): CoworkerJob {
    if (isStarting(stats)) return 'trial'
    if (stats.pagesRead / stats.runs >= PAGES_PER_RUN_DETECTIVE) return 'detective'
    const calls = stats.apps.reduce((sum, app) => sum + app.calls, 0)
    const byCategory = new Map<CoworkerShareAppCategory, number>()
    for (const app of stats.apps) byCategory.set(app.category, (byCategory.get(app.category) ?? 0) + app.calls)
    const [top] = [...byCategory].sort((a, b) => b[1] - a[1])
    if (top && calls > 0 && top[1] / calls >= CATEGORY_SHARE) return CATEGORY_JOB[top[0]]
    if (stats.words / stats.runs >= WORDS_PER_RUN_WRITER) return 'writer'
    return 'swissKnife'
}

export type CoworkerHourMood = 'early' | 'morning' | 'lunch' | 'afternoon' | 'evening' | 'night'

export function peakHour(hourly: number[]) {
    return hourly.reduce((best, runs, hour) => (runs > hourly[best] ? hour : best), 0)
}

export function hourMoodOf(hour: number): CoworkerHourMood {
    if (hour >= 5 && hour < 9) return 'early'
    if (hour >= 9 && hour < 12) return 'morning'
    if (hour >= 12 && hour < 14) return 'lunch'
    if (hour >= 14 && hour < 19) return 'afternoon'
    if (hour >= 19 && hour < 23) return 'evening'
    return 'night'
}

export function cardsOf(stats: CoworkerShareStats): CoworkerShareCardId[] {
    if (isStarting(stats)) return ['portrait', 'start', 'invite']
    return ['portrait', 'work', ...(stats.apps.length > 0 ? (['apps'] as const) : []), 'hour', 'invite']
}
