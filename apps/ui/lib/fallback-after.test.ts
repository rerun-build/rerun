import { afterEach, describe, expect, it, vi } from 'vitest'

import { fallbackAfter } from './fallback-after'

afterEach(() => {
    vi.useRealTimers()
})

describe('fallbackAfter', () => {
    it('gives what the promise gives in time', async () => {
        await expect(fallbackAfter(Promise.resolve('read'), 'none', 1000)).resolves.toBe('read')
    })

    it('gives the fallback when the promise fails', async () => {
        await expect(fallbackAfter(Promise.reject(new Error('down')), 'none', 1000)).resolves.toBe('none')
    })

    it('gives the fallback once the promise takes longer than its time, and leaves no timer behind', async () => {
        vi.useFakeTimers()
        const answer = fallbackAfter(new Promise<string>(() => {}), 'none', 3000)
        await vi.advanceTimersByTimeAsync(3000)
        await expect(answer).resolves.toBe('none')
        expect(vi.getTimerCount()).toBe(0)
    })

    it('clears its timer when the promise answers first', async () => {
        vi.useFakeTimers()
        await expect(fallbackAfter(Promise.resolve('read'), 'none', 3000)).resolves.toBe('read')
        expect(vi.getTimerCount()).toBe(0)
    })
})
