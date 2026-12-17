import { DAY_MS } from '@rerun/contracts'
// Every way a trial gets more days (the getting-started steps, the offer of its last days, the one
// that answers a cancellation) shares one ceiling: the machines are nearly full, and a trial that
// never ends is a plan nobody pays for.
export const TRIAL_MAX_DAYS = 10

// How many of the `wanted` days still fit under the ceiling, counted from the start of the trial.
// A trial whose start is unknown gets none: its length cannot be checked.
export function grantableTrialDays(trial: { startedAt: Date | null; endsAt: Date | null }, wanted: number): number {
    if (!trial.startedAt || !trial.endsAt) return 0
    const lengthDays = Math.round((trial.endsAt.getTime() - trial.startedAt.getTime()) / DAY_MS)
    return Math.max(0, Math.min(wanted, TRIAL_MAX_DAYS - lengthDays))
}
