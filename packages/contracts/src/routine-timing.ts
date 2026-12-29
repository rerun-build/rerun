import { Cron } from 'croner'

import { DAY_MS } from './durations.js'
import { everyWeeksOf, localIsoDate, localIsoMinute, nextRunOnWeeks } from './schedule-weeks.js'

// When a routine runs, as the web and the phone edit it. `runAtLocal` is the wall clock of the routine's
// zone (YYYY-MM-DDTHH:mm). An empty zone is the device's.
export type RoutineTiming = { mode: 'cron'; cron: string; everyWeeks: number | null; weeksFrom?: string } | { mode: 'runAt'; runAtLocal: string }

export const ROUTINE_REPEATS = ['hourly', 'daily', 'weekly', 'monthly'] as const
type RoutineRepeat = (typeof ROUTINE_REPEATS)[number]

// `custom` is a cron the controls cannot write (`*/10 * * * *`, a list of hours): kept as it is until
// another rhythm is picked. `days` are the cron's, 0 for Sunday. `date` is empty until one is picked.
export type ManualSchedule = { kind: 'once' | RoutineRepeat | 'custom'; date: string; time: string; days: number[]; everyWeeks: number; weeksFrom?: string; dayOfMonth: number; cron: string }

// Monday first, as the weeks of a routine run.
export const ROUTINE_WEEKDAYS = [1, 2, 3, 4, 5, 6, 0]

// What the menus of the web and the phone offer.
export const ROUTINE_WEEK_STEPS = [1, 2, 3, 4]
export const ROUTINE_MINUTES = Array.from({ length: 12 }, (_, index) => String(index * 5).padStart(2, '0'))
export const ROUTINE_MONTH_DAYS = Array.from({ length: 31 }, (_, index) => index + 1)

type SavedTiming = { cron: string | null; runAt: string | null; everyWeeks?: number | null; weeksFrom?: string | null }
type Cadence = { everyWeeks?: number | null; weeksFrom?: string | null }

const NUMBER = /^\d{1,2}$/
const LOCAL_MINUTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
const pad = (value: number) => String(value).padStart(2, '0')

function field(value: string, min: number, max: number): number | null {
    if (!NUMBER.test(value)) return null
    const number = Number(value)
    return number >= min && number <= max ? number : null
}

function daysOf(value: string): number[] | null {
    const days = new Set<number>()
    for (const part of value.split(',')) {
        const range = /^([0-7])(?:-([0-7]))?$/.exec(part)
        if (!range) return null
        const [from, to] = [Number(range[1]), Number(range[2] ?? range[1])]
        if (to < from) return null
        for (let day = from; day <= to; day++) days.add(day % 7)
    }
    return ROUTINE_WEEKDAYS.filter(day => days.has(day))
}

export function timingOf(routine: SavedTiming, timezone: string | null): RoutineTiming {
    if (routine.runAt) return { mode: 'runAt', runAtLocal: localIsoMinute(new Date(routine.runAt), timezone || null) }
    return { mode: 'cron', cron: routine.cron ?? '', everyWeeks: everyWeeksOf(routine.everyWeeks), ...(routine.weeksFrom && { weeksFrom: routine.weeksFrom }) }
}

export function sameTiming(a: RoutineTiming, b: RoutineTiming): boolean {
    if (a.mode === 'runAt') return b.mode === 'runAt' && a.runAtLocal === b.runAtLocal
    return b.mode === 'cron' && a.cron === b.cron && a.everyWeeks === b.everyWeeks && a.weeksFrom === b.weeksFrom
}

export function readTiming(timing: RoutineTiming): ManualSchedule {
    const base: ManualSchedule = { kind: 'custom', date: '', time: '09:00', days: [1, 2, 3, 4, 5], everyWeeks: 1, dayOfMonth: 1, cron: '' }
    if (timing.mode === 'runAt') {
        const [date, time] = timing.runAtLocal.split('T')
        return { ...base, kind: 'once', date, time: time?.slice(0, 5) || base.time }
    }
    const everyWeeks = everyWeeksOf(timing.everyWeeks) ?? 1
    const custom: ManualSchedule = { ...base, cron: timing.cron, everyWeeks, ...(timing.weeksFrom && { weeksFrom: timing.weeksFrom }) }
    const fields = timing.cron.trim().split(/\s+/)
    if (fields.length !== 5) return custom
    const [minuteField, hourField, dayField, month, dayOfWeek] = fields
    const minute = field(minuteField, 0, 59)
    if (month !== '*' || minute === null) return custom
    const everyWeek = everyWeeks === 1
    if (hourField === '*') return dayField === '*' && dayOfWeek === '*' && everyWeek ? { ...custom, kind: 'hourly', time: `09:${pad(minute)}` } : custom
    const hour = field(hourField, 0, 23)
    if (hour === null) return custom
    const timed: ManualSchedule = { ...custom, time: `${pad(hour)}:${pad(minute)}` }
    if (dayField !== '*') {
        const dayOfMonth = field(dayField, 1, 31)
        return dayOfMonth !== null && dayOfWeek === '*' && everyWeek ? { ...timed, kind: 'monthly', dayOfMonth } : custom
    }
    if (dayOfWeek === '*') return everyWeek ? { ...timed, kind: 'daily' } : { ...timed, kind: 'weekly', days: ROUTINE_WEEKDAYS }
    const days = daysOf(dayOfWeek)
    return days ? { ...timed, kind: 'weekly', days } : custom
}

export function writeTiming(manual: ManualSchedule): RoutineTiming {
    const [hour, minute] = manual.time.split(':').map(Number)
    const cron = (value: string): RoutineTiming => ({ mode: 'cron', cron: value, everyWeeks: null })
    const onWeeks = (value: string): RoutineTiming => {
        const everyWeeks = everyWeeksOf(manual.everyWeeks)
        return { mode: 'cron', cron: value, everyWeeks, ...(everyWeeks && manual.weeksFrom && { weeksFrom: manual.weeksFrom }) }
    }
    switch (manual.kind) {
        case 'once':
            return { mode: 'runAt', runAtLocal: `${manual.date}T${manual.time}` }
        case 'hourly':
            return cron(`${minute} * * * *`)
        case 'daily':
            return cron(`${minute} ${hour} * * *`)
        case 'weekly': {
            const sorted = [...manual.days].sort().join()
            const days = manual.days.length === 7 ? '*' : sorted === '1,2,3,4,5' ? '1-5' : sorted
            return onWeeks(`${minute} ${hour} * * ${days}`)
        }
        case 'monthly':
            return cron(`${minute} ${hour} ${manual.dayOfMonth} * *`)
        case 'custom':
            return onWeeks(manual.cron)
    }
}

// The instant of a wall clock in `timezone`, null when it names none. croner reads a date left out as
// the year 2000 instead of refusing it.
export function runAtIso(runAtLocal: string, timezone: string | null): string | null {
    if (!LOCAL_MINUTE.test(runAtLocal)) return null
    try {
        return new Cron(`${runAtLocal}:00`, { timezone: timezone || undefined }).nextRun(new Date(0))?.toISOString() ?? null
    } catch {
        return null
    }
}

// The next run once saved, null for a time already past or a cron that never runs. `saved` is the cadence
// the routine has today: like the engine (`anchored` in schedules/loader.ts), the first week is the one
// given, or the routine's own while it keeps the same cadence, or else the week of the cron's next run.
export function nextRunOf(timing: RoutineTiming, timezone: string | null, now: Date, saved?: Cadence | null): Date | null {
    if (timing.mode === 'runAt') {
        const instant = runAtIso(timing.runAtLocal, timezone)
        return instant && Date.parse(instant) > now.getTime() ? new Date(instant) : null
    }
    try {
        const cron = new Cron(timing.cron, { timezone: timezone || undefined })
        const next = cron.nextRun(now)
        if (!next || !timing.everyWeeks) return next
        const kept = saved?.everyWeeks === timing.everyWeeks ? saved.weeksFrom : null
        const weeksFrom = timing.weeksFrom ?? kept ?? localIsoDate(next, timezone || null)
        return nextRunOnWeeks(from => cron.nextRun(from), now, { everyWeeks: timing.everyWeeks, weeksFrom, timezone: timezone || null })
    } catch {
        return null
    }
}

// What a control changes. Another number of weeks forgets the first week of the old one.
export function changeSchedule(manual: ManualSchedule, change: Partial<ManualSchedule>): ManualSchedule {
    const { weeksFrom, ...kept } = manual
    const sameWeeks = change.everyWeeks === undefined || change.everyWeeks === manual.everyWeeks
    return { ...kept, ...(sameWeeks && weeksFrom && { weeksFrom }), ...change }
}

// The days once `day` is pressed, null for the last one left: a week keeps a day.
export function toggleWeekday(days: number[], day: number): number[] | null {
    const next = ROUTINE_WEEKDAYS.filter(each => days.includes(each) !== (each === day))
    return next.length > 0 ? next : null
}

// A repeating routine made to run once starts from its next run, unless a date still to come was picked before.
export function onceFrom(manual: ManualSchedule, timezone: string | null, now: Date, nextRun: Date | null): ManualSchedule {
    const once: ManualSchedule = { ...manual, kind: 'once' }
    if (manual.date && nextRunOf(writeTiming(once), timezone, now)) return once
    const [date, time] = localIsoMinute(nextRun ?? new Date(now.getTime() + DAY_MS), timezone || null).split('T')
    return { ...once, date, time }
}
