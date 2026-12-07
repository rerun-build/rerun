import { describe, expect, it, vi } from 'vitest'

import { minuteWindow, tooManyCalls } from './window'

const NOW = 1_800_000_000_000

describe('minuteWindow', () => {
    it('lets a key make its calls of the minute, then says how long to wait', () => {
        const calls = minuteWindow(3)
        for (let call = 0; call < 3; call += 1) expect(calls.retryAfterSeconds('k1', NOW + call)).toBeNull()
        expect(calls.retryAfterSeconds('k1', NOW + 15_000)).toBe(45)
        expect(calls.retryAfterSeconds('k1', NOW + 59_900)).toBe(1)
    })

    it('opens a new minute once the last one is over, and counts each key on its own', () => {
        const calls = minuteWindow(1)
        expect(calls.retryAfterSeconds('k1', NOW)).toBeNull()
        expect(calls.retryAfterSeconds('k1', NOW)).not.toBeNull()
        expect(calls.retryAfterSeconds('k2', NOW)).toBeNull()
        expect(calls.retryAfterSeconds('k1', NOW + 60_000)).toBeNull()
    })

    it('tells of a key held back once per minute, however long it keeps calling', () => {
        const onFirstRefusal = vi.fn()
        const calls = minuteWindow(1, onFirstRefusal)
        for (let call = 0; call < 50; call += 1) calls.retryAfterSeconds('looping', NOW + call)
        expect(onFirstRefusal).toHaveBeenCalledExactlyOnceWith('looping')
        calls.retryAfterSeconds('looping', NOW + 60_000)
        calls.retryAfterSeconds('looping', NOW + 60_001)
        expect(onFirstRefusal).toHaveBeenCalledTimes(2)
    })

    it('says how long to wait in words a coworker can act on', () => {
        expect(tooManyCalls(42)).toContain('Wait 42 seconds')
    })
})
