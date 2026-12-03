import { beforeEach, describe, expect, it } from 'vitest'

import { CALLS_PER_MINUTE, forgetRateWindows, retryAfterSeconds } from './rate-limit'

const NOW = 1_800_000_000_000

beforeEach(() => forgetRateWindows())

describe('retryAfterSeconds', () => {
    it('lets a key make its calls of the minute, then says how long to wait', () => {
        for (let call = 0; call < CALLS_PER_MINUTE; call += 1) expect(retryAfterSeconds('k1', NOW + call)).toBeNull()
        expect(retryAfterSeconds('k1', NOW + 15_000)).toBe(45)
        expect(retryAfterSeconds('k1', NOW + 59_900)).toBe(1)
    })

    it('opens a new minute once the last one is over', () => {
        for (let call = 0; call <= CALLS_PER_MINUTE; call += 1) retryAfterSeconds('k1', NOW)
        expect(retryAfterSeconds('k1', NOW + 60_000)).toBeNull()
    })

    it('counts each key on its own', () => {
        for (let call = 0; call < CALLS_PER_MINUTE; call += 1) retryAfterSeconds('k1', NOW)
        expect(retryAfterSeconds('k1', NOW)).not.toBeNull()
        expect(retryAfterSeconds('k2', NOW)).toBeNull()
    })
})
