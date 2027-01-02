import { EVERY_WEEKS_MAX, isValidWeeksFrom, localIsoDate, nextRunOnWeeks } from '@rerun/contracts'
import { Cron } from 'croner'
import type { Schedule } from './loader.js'

type CronTiming = Pick<Schedule, 'cron' | 'timezone' | 'everyWeeks' | 'weeksFrom'>

function cronFor(schedule: CronTiming): Cron {
    return new Cron(schedule.cron as string, schedule.timezone ? { timezone: schedule.timezone } : undefined)
}

export function isValidCron(expr: string): boolean {
    try {
        new Cron(expr)
        return true
    } catch {
        return false
    }
}

/**
 * Whether croner can run a schedule in `timezone`: an IANA name ('Europe/Paris') or an alias the
 * platform knows ('UTC'). croner takes any string when the schedule is built and only throws when
 * it computes a run, so this asks it for one.
 */
export function isValidTimezone(timezone: string): boolean {
    try {
        new Cron('* * * * *', { timezone }).nextRun()
        return true
    } catch {
        return false
    }
}

/**
 * The next run after `from`, or null when croner can't compute one: a timezone or cron edited into
 * the file by hand, or written before both were checked. Such a schedule never fires, and the
 * scheduler's tick goes on to the others instead of throwing.
 */
function nextCronRun(schedule: CronTiming, from: Date): Date | null {
    try {
        const cron = cronFor(schedule)
        return nextRunOnWeeks(start => cron.nextRun(start), from, schedule)
    } catch {
        return null
    }
}

// The date that opens the routine's weeks when nobody gave one: the day of the cron's next run.
export function firstWeekOf(schedule: CronTiming, now: Date): string | null {
    try {
        const next = cronFor(schedule).nextRun(now)
        return next ? localIsoDate(next, schedule.timezone) : null
    } catch {
        return null
    }
}

// What the next run of a cron is counted from.
export function countedSince(schedule: Pick<Schedule, 'countsFrom' | 'lastRunAt' | 'createdAt'>): string {
    return schedule.countsFrom ?? schedule.lastRunAt ?? schedule.createdAt
}

// The occurrence the routine is waiting to run: its date, or the cron's first run since `countedSince`.
export function dueAt(schedule: Schedule, now: Date): Date | null {
    if (!schedule.enabled) return null
    if (schedule.runAt) return schedule.lastRunAt ? null : new Date(schedule.runAt)
    if (!schedule.cron) return null
    const baseline = countedSince(schedule)
    return nextCronRun(schedule, baseline ? new Date(baseline) : now)
}

export function isDue(schedule: Schedule, now: Date): boolean {
    const due = dueAt(schedule, now)
    return Boolean(due && due.getTime() <= now.getTime())
}

export function nextRunAt(schedule: Schedule, now: Date): string | null {
    if (!schedule.enabled) return null
    if (schedule.runAt) return schedule.lastRunAt ? null : schedule.runAt
    if (!schedule.cron) return null
    const next = nextCronRun(schedule, now)
    return next ? next.toISOString() : null
}

// A routine that names no zone runs in the machine's, which is not the workspace's: the model is told
// which one, or it reads a routine made before the workspace had a zone as if it ran in that zone.
export function scheduleZoneText(schedule: Pick<Schedule, 'timezone'>): string {
    return schedule.timezone ?? `${Intl.DateTimeFormat().resolvedOptions().timeZone} (the machine's zone, as the routine names none)`
}

// Why a cadence in weeks can't be saved as given, or null. `hasCron` is the routine's once saved.
export function weeksRefusal(input: { everyWeeks?: number | null; weeksFrom?: string | null }, hasCron: boolean): string | null {
    const { everyWeeks, weeksFrom } = input
    if (everyWeeks != null && (!Number.isInteger(everyWeeks) || everyWeeks < 1 || everyWeeks > EVERY_WEEKS_MAX)) return `everyWeeks must be a whole number from 1 to ${EVERY_WEEKS_MAX}`
    if (weeksFrom && !isValidWeeksFrom(weeksFrom)) return `Invalid weeksFrom: ${weeksFrom}. Use a date, YYYY-MM-DD.`
    if ((everyWeeks ?? 1) > 1 && !hasCron) return 'everyWeeks goes with a cron: a one-shot runs once.'
    return null
}

export function scheduleWeeksText(schedule: Pick<Schedule, 'everyWeeks' | 'weeksFrom'>): string {
    return schedule.everyWeeks ? `every ${schedule.everyWeeks} weeks, from the week of ${schedule.weeksFrom}` : ''
}

export function scheduleTimingText(schedule: Pick<Schedule, 'cron' | 'runAt' | 'timezone' | 'everyWeeks' | 'weeksFrom'>): string {
    if (!schedule.cron) return `once ${schedule.runAt}`
    const weeks = scheduleWeeksText(schedule)
    return `cron ${schedule.cron} in ${scheduleZoneText(schedule)}${weeks ? `, ${weeks}` : ''}`
}
