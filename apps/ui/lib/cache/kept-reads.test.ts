import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { keptReads } from './kept-reads'

describe('keptReads', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    const reads = () => keptReads<{ failed: boolean; n: number }>({ ttlMs: 60_000, failedTtlMs: 5_000, max: 2 })

    it('shares one read until it expires', async () => {
        const read = reads()
        const load = vi.fn(async () => ({ failed: false, n: load.mock.calls.length }))
        await Promise.all([read('a', load), read('a', load)])
        await read('a', load)
        expect(load).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(60_001)
        await read('a', load)
        expect(load).toHaveBeenCalledTimes(2)
    })

    it('keeps a failed read for less time, and reads it again on demand', async () => {
        const read = reads()
        const load = vi.fn(async () => ({ failed: true, n: 0 }))
        await read('a', load)
        await read('a', load)
        expect(load).toHaveBeenCalledTimes(1)
        await read('a', load, { retryFailed: true })
        expect(load).toHaveBeenCalledTimes(2)
        vi.advanceTimersByTime(5_001)
        await read('a', load)
        expect(load).toHaveBeenCalledTimes(3)
    })

    it('drops the oldest key past its size', async () => {
        const read = reads()
        const load = vi.fn(async () => ({ failed: false, n: 0 }))
        await read('a', load)
        await read('b', load)
        await read('c', load)
        await read('a', load)
        expect(load).toHaveBeenCalledTimes(4)
    })
})
