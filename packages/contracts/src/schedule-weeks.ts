import { DAY_MS } from './durations.js'

// A routine that runs one week out of N: its cron says the days and the time, `everyWeeks` how many
// weeks apart, `weeksFrom` the first week it runs. Weeks run Monday to Sunday on the calendar of the
// routine's zone, so a change of clock never moves a run into another week.

export const EVERY_WEEKS_MAX = 52

export type WeeksCadence = { everyWeeks?: number | null; weeksFrom?: string | null; timezone: string | null }

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/
// The search gives up after this many candidates, a cron firing every minute included.
const MAX_CANDIDATES = 2000

// null for "every week": a value from a file or a caller that is not a whole number of weeks above one.
export function everyWeeksOf(value: unknown): number | null {
    return typeof value === 'number' && Number.isInteger(value) && value >= 2 && value <= EVERY_WEEKS_MAX ? value : null
}

function dayOfIsoDate(value: string): number | null {
    const match = ISO_DATE.exec(value)
    if (!match) return null
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
    const time = Date.UTC(year, month - 1, day)
    const date = new Date(time)
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
    return time / DAY_MS
}

export function isValidWeeksFrom(value: string): boolean {
    return dayOfIsoDate(value) !== null
}

const formatters = new Map<string, Intl.DateTimeFormat>()

// A zone left out is the machine's, as croner reads a cron that names none.
function formatterFor(timezone: string | null): Intl.DateTimeFormat {
    const key = timezone ?? ''
    let formatter = formatters.get(key)
    if (!formatter) {
        formatter = new Intl.DateTimeFormat('en-US', { timeZone: timezone ?? undefined, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' })
        formatters.set(key, formatter)
    }
    return formatter
}

// The wall clock of `date` in `timezone`, written as if it were UTC.
function wallTime(date: Date, timezone: string | null): number {
    const parts = formatterFor(timezone).formatToParts(date)
    const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(part => part.type === type)?.value ?? 0)
    return Date.UTC(value('year'), value('month') - 1, value('day'), value('hour') % 24, value('minute'), value('second'))
}

function localDay(date: Date, timezone: string | null): number {
    return Math.floor(wallTime(date, timezone) / DAY_MS)
}

// 1970-01-01 was a Thursday: three days on, a Monday opens week 1.
function weekOfDay(day: number): number {
    return Math.floor((day + 3) / 7)
}

// The calendar date of `date` in `timezone`, as YYYY-MM-DD.
export function localIsoDate(date: Date, timezone: string | null): string {
    return new Date(localDay(date, timezone) * DAY_MS).toISOString().slice(0, 10)
}

// The wall clock of `date` in `timezone`, as YYYY-MM-DDTHH:mm.
export function localIsoMinute(date: Date, timezone: string | null): string {
    return new Date(wallTime(date, timezone)).toISOString().slice(0, 16)
}

function firstWeek(cadence: WeeksCadence): number | null {
    if (!everyWeeksOf(cadence.everyWeeks) || !cadence.weeksFrom) return null
    const day = dayOfIsoDate(cadence.weeksFrom)
    return day === null ? null : weekOfDay(day)
}

export function isScheduleWeek(date: Date, cadence: WeeksCadence): boolean {
    const first = firstWeek(cadence)
    if (first === null) return true
    const weeks = weekOfDay(localDay(date, cadence.timezone)) - first
    return weeks >= 0 && weeks % (cadence.everyWeeks as number) === 0
}

// Just before Monday's midnight of `week` in the routine's zone: an hour early, for a zone whose clock
// changes at midnight, the candidates of that hour are still checked one by one.
function beforeWeek(week: number, timezone: string | null): Date {
    const monday = (week * 7 - 3) * DAY_MS
    const offset = wallTime(new Date(monday), timezone) - monday
    return new Date(monday - offset - 3_600_000)
}

// The first of the routine's weeks after `week`.
function nextScheduleWeek(week: number, first: number, everyWeeks: number): number {
    return week < first ? first : first + (Math.floor((week - first) / everyWeeks) + 1) * everyWeeks
}

// The first run of `next` (the cron's own, from croner) after `from` that falls on one of the routine's
// weeks. A routine with no cadence is the cron as it is.
export function nextRunOnWeeks(next: (from: Date) => Date | null, from: Date, cadence: WeeksCadence): Date | null {
    const first = firstWeek(cadence)
    if (first === null) return next(from)
    const everyWeeks = cadence.everyWeeks as number
    const opening = beforeWeek(first, cadence.timezone)
    let cursor = opening.getTime() > from.getTime() ? opening : from
    for (let i = 0; i < MAX_CANDIDATES; i++) {
        const candidate = next(cursor)
        if (!candidate || isScheduleWeek(candidate, cadence)) return candidate
        const week = weekOfDay(localDay(candidate, cadence.timezone))
        const skip = beforeWeek(nextScheduleWeek(week, first, everyWeeks), cadence.timezone)
        cursor = skip.getTime() > candidate.getTime() ? skip : candidate
    }
    return null
}
