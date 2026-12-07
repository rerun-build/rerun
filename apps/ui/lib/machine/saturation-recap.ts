import type { MachineSaturationRecap, MachineSaturationSamples } from '@rerun/contracts'

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS

export const SATURATION_RECAP_HOURS = 24
export const SATURATION_RECAP_WINDOW_MS = SATURATION_RECAP_HOURS * HOUR_MS

// A burst of work saturates a machine for a minute or two and passes: only a stretch of at least this
// many minutes in a row counts.
const MIN_STREAK_MINUTES = 3
// Below this many minutes over the day, the machine was busy, not too small.
const MIN_SATURATED_MINUTES = 10
// The host samples once a minute: a gap wider than this between two saturated samples ends a stretch.
const STREAK_GAP_MS = 1.5 * MINUTE_MS
// A run that fails while the machine is saturated often ends a few minutes after it, once its tools time out.
const FAILURE_GRACE_MS = 10 * MINUTE_MS

// The day of a machine as the reminder draws it, or null when it was not saturated long enough to say so.
export function buildSaturationRecap(samples: MachineSaturationSamples, failedAt: string[], now: Date): MachineSaturationRecap | null {
    const from = now.getTime() - SATURATION_RECAP_WINDOW_MS
    const minutes = samples.saturatedAt
        .map(at => Date.parse(at))
        .filter(at => at >= from && at <= now.getTime())
        .sort((a, b) => a - b)
    const counted = longStretches(minutes)
    if (counted.length < MIN_SATURATED_MINUTES) return null

    const hours = Array<number>(SATURATION_RECAP_HOURS).fill(0)
    for (const at of counted) {
        const hour = Math.min(SATURATION_RECAP_HOURS - 1, Math.floor((at - from) / HOUR_MS))
        hours[hour] = Math.min(60, hours[hour] + 1)
    }
    const failedTasks = failedAt.map(at => Date.parse(at)).filter(at => counted.some(minute => at >= minute - MINUTE_MS && at <= minute + FAILURE_GRACE_MS)).length
    return { hours, failedTasks, size: samples.size, lastSaturatedAt: new Date(counted.at(-1)!).toISOString() }
}

function longStretches(minutes: number[]): number[] {
    const stretches: number[][] = []
    for (const at of minutes) {
        const current = stretches.at(-1)
        if (current && at - current.at(-1)! <= STREAK_GAP_MS) current.push(at)
        else stretches.push([at])
    }
    return stretches.filter(stretch => stretch.length >= MIN_STREAK_MINUTES).flat()
}
