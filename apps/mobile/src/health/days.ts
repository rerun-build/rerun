import { HEALTH_WORKOUTS_PER_DAY_MAX, type HealthDay } from '@rerun/contracts'

// What a phone measured, brought down to one summary per day on the phone's own calendar.

export const MINUTE_MS = 60_000
const MINUTES_MAX = 2880
const BEATS_MAX = 400
const STEPS_MAX = 1_000_000
// Up for less than this, it is still the same night.
const SAME_NIGHT_GAP_MS = 3 * 60 * MINUTE_MS

const two = (value: number) => String(value).padStart(2, '0')

export const localDay = (date: Date): string => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
const localMinute = (date: Date): string => `${localDay(date)}T${two(date.getHours())}:${two(date.getMinutes())}`

// The midnights of the last `count` days, the oldest first, today included.
export function lastDays(count: number, now = new Date()): Date[] {
    return Array.from({ length: count }, (_, index) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - (count - 1 - index)))
}

export type Span = { start: Date; end: Date }

type Sleep = NonNullable<HealthDay['sleep']>
export type Heart = NonNullable<HealthDay['heart']>
export type Workout = { type: string; start: Date; minutes: number }

// The longest sleep that ended on each day, a nap left out. A watch and a phone that both measured the
// night overlap: what they share is counted once.
export function sleepByDay(asleep: readonly Span[]): Map<string, Sleep> {
    const periods: { start: number; end: number; asleepMs: number }[] = []
    for (const span of [...asleep].sort((a, b) => a.start.getTime() - b.start.getTime())) {
        const start = span.start.getTime()
        const end = span.end.getTime()
        if (end <= start) continue
        const last = periods.at(-1)
        if (last && start - last.end < SAME_NIGHT_GAP_MS) {
            last.asleepMs += Math.max(0, end - Math.max(start, last.end))
            last.end = Math.max(last.end, end)
        } else periods.push({ start, end, asleepMs: end - start })
    }
    const longest = new Map<string, (typeof periods)[number]>()
    for (const period of periods) {
        const day = localDay(new Date(period.end))
        if (period.asleepMs > (longest.get(day)?.asleepMs ?? 0)) longest.set(day, period)
    }
    return new Map([...longest].map(([day, period]) => [day, { minutes: Math.min(MINUTES_MAX, Math.round(period.asleepMs / MINUTE_MS)), start: localMinute(new Date(period.start)), end: localMinute(new Date(period.end)) }]))
}

export type HealthReadings = {
    steps?: ReadonlyMap<string, number>
    asleep?: readonly Span[]
    heart?: ReadonlyMap<string, Partial<Heart>>
    workouts?: readonly Workout[]
}

// Health Connect answers 0 for a day without a beat.
const beats = (value: number | null | undefined) => (value ? Math.min(BEATS_MAX, Math.round(value)) : null)

function heartOf(measured: Partial<Heart> | undefined): Heart | null {
    const heart = { resting: beats(measured?.resting), average: beats(measured?.average), min: beats(measured?.min), max: beats(measured?.max) }
    return Object.values(heart).some(value => value !== null) ? heart : null
}

export function toHealthDays(days: readonly Date[], { steps, asleep, heart, workouts = [] }: HealthReadings): HealthDay[] {
    const nights = sleepByDay(asleep ?? [])
    return days.map(midnight => {
        const date = localDay(midnight)
        const walked = steps?.get(date)
        return {
            date,
            steps: walked === undefined ? null : Math.min(STEPS_MAX, Math.round(walked)),
            sleep: nights.get(date) ?? null,
            heart: heartOf(heart?.get(date)),
            workouts: workouts
                .filter(workout => localDay(workout.start) === date)
                .slice(-HEALTH_WORKOUTS_PER_DAY_MAX)
                .map(workout => ({ type: workout.type, start: localMinute(workout.start), minutes: Math.min(MINUTES_MAX, Math.round(workout.minutes)) })),
        }
    })
}

// "HIGH_INTENSITY_INTERVAL_TRAINING" and "highIntensityIntervalTraining" both read as words.
export function workoutName(type: string | undefined): string {
    if (!type) return 'workout'
    return type
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replaceAll('_', ' ')
        .toLowerCase()
        .slice(0, 40)
}
