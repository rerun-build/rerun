// The five rhythms a phone edits a routine in, read from and written back to its cron. Any other cron
// (a list of days, a day of the month, every other week) is left as it is: the phone shows it, the web
// changes it (RER-1297).
export const ROUTINE_RHYTHMS = ['every10min', 'hourly', 'daily', 'weekdays', 'weekly'] as const
export type RoutineRhythm = (typeof ROUTINE_RHYTHMS)[number]

// `day` is the cron's weekday, 0 for Sunday; `hour` and `minute` are read in the routine's time zone.
export type RoutineCadence = { rhythm: RoutineRhythm; hour: number; minute: number; day: number }

const NUMBER = /^\d{1,2}$/

function field(value: string, max: number): number | null {
    if (!NUMBER.test(value)) return null
    const number = Number(value)
    return number <= max ? number : null
}

export function routineCadence(cron: string | null, everyWeeks: number | null = null): RoutineCadence | null {
    if (!cron || (everyWeeks ?? 1) > 1) return null
    const fields = cron.trim().split(/\s+/)
    if (fields.length !== 5) return null
    const [minuteField, hourField, dayOfMonth, month, dayOfWeek] = fields
    if (dayOfMonth !== '*' || month !== '*') return null
    if (minuteField === '*/10' && hourField === '*' && dayOfWeek === '*') return { rhythm: 'every10min', hour: 9, minute: 0, day: 1 }
    const minute = field(minuteField, 59)
    if (minute === null) return null
    if (hourField === '*') return dayOfWeek === '*' ? { rhythm: 'hourly', hour: 9, minute, day: 1 } : null
    const hour = field(hourField, 23)
    if (hour === null) return null
    if (dayOfWeek === '*') return { rhythm: 'daily', hour, minute, day: 1 }
    if (dayOfWeek === '1-5') return { rhythm: 'weekdays', hour, minute, day: 1 }
    const day = field(dayOfWeek, 7)
    return day === null ? null : { rhythm: 'weekly', hour, minute, day: day % 7 }
}

export function cronOfCadence({ rhythm, hour, minute, day }: RoutineCadence): string {
    switch (rhythm) {
        case 'every10min':
            return '*/10 * * * *'
        case 'hourly':
            return `${minute} * * * *`
        case 'daily':
            return `${minute} ${hour} * * *`
        case 'weekdays':
            return `${minute} ${hour} * * 1-5`
        case 'weekly':
            return `${minute} ${hour} * * ${day}`
    }
}
