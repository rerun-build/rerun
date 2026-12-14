import { describe, expect, it } from 'vitest'
import { grantableTrialDays, TRIAL_MAX_DAYS } from './trial-extension'

const DAY = 24 * 60 * 60_000
const start = new Date('2026-12-01T10:00:00Z')
const trial = (days: number) => ({ startedAt: start, endsAt: new Date(start.getTime() + days * DAY) })

describe('grantableTrialDays', () => {
    it('gives what is asked while the trial stays under the ceiling', () => {
        expect(grantableTrialDays(trial(5), 1)).toBe(1)
        expect(grantableTrialDays(trial(5), 5)).toBe(5)
    })

    it('gives only what fits, and nothing past it', () => {
        expect(TRIAL_MAX_DAYS).toBe(10)
        expect(grantableTrialDays(trial(8), 3)).toBe(2)
        expect(grantableTrialDays(trial(10), 1)).toBe(0)
        expect(grantableTrialDays(trial(12), 1)).toBe(0)
    })

    it('gives nothing to a trial whose start is unknown', () => {
        expect(grantableTrialDays({ startedAt: null, endsAt: new Date() }, 1)).toBe(0)
    })
})
