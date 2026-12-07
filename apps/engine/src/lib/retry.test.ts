import { afterEach, describe, expect, it, vi } from 'vitest'
import { withRetry } from './retry.js'

function recorder() {
    const waits: number[] = []
    return { waits, wait: async (ms: number) => void waits.push(ms) }
}

afterEach(() => {
    vi.useRealTimers()
})

describe('withRetry', () => {
    it('returns the first value nothing asks to retry, without waiting', async () => {
        const { waits, wait } = recorder()
        const attempt = vi.fn(async () => 'ok')

        expect(await withRetry(attempt, { delaysMs: [10, 20], wait })).toBe('ok')
        expect(attempt).toHaveBeenCalledOnce()
        expect(waits).toEqual([])
    })

    it('tries a throw again after each delay, then lets the last one through', async () => {
        const { waits, wait } = recorder()
        const attempt = vi.fn(async () => {
            throw new Error(`failure ${attempt.mock.calls.length}`)
        })

        await expect(withRetry(attempt, { delaysMs: [10, 20], wait })).rejects.toThrow('failure 3')
        expect(attempt).toHaveBeenCalledTimes(3)
        expect(waits).toEqual([10, 20])
    })

    it('stops at once on a throw it is told not to retry', async () => {
        const { waits, wait } = recorder()
        const attempt = vi.fn(async () => {
            throw new Error('final')
        })

        await expect(withRetry(attempt, { delaysMs: [10, 20], retryOnError: () => false, wait })).rejects.toThrow('final')
        expect(attempt).toHaveBeenCalledOnce()
        expect(waits).toEqual([])
    })

    it('tries a value again while asked to, and hands back the last one when the delays run out', async () => {
        const { waits, wait } = recorder()
        const statuses = [503, 429, 503]
        const attempt = vi.fn(async () => statuses.shift()!)

        expect(await withRetry(attempt, { delaysMs: [1, 2], retryWhen: status => status >= 429, wait })).toBe(503)
        expect(attempt).toHaveBeenCalledTimes(3)
        expect(waits).toEqual([1, 2])
    })

    it('recovers when a later attempt succeeds', async () => {
        const { wait } = recorder()
        const attempt = vi.fn().mockRejectedValueOnce(new Error('busy')).mockResolvedValueOnce('done')

        expect(await withRetry(attempt, { delaysMs: [5], wait })).toBe('done')
        expect(attempt).toHaveBeenCalledTimes(2)
    })

    it('says which throw it is about to retry and after how long', async () => {
        const { wait } = recorder()
        const seen: [string, number][] = []
        const attempt = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce('up')

        await withRetry(attempt, { delaysMs: [7, 9], wait, onRetryError: (err, delayMs) => seen.push([(err as Error).message, delayMs]) })
        expect(seen).toEqual([['down', 7]])
    })

    it('runs once with no delay at all', async () => {
        const attempt = vi.fn(async () => {
            throw new Error('once')
        })

        await expect(withRetry(attempt, { delaysMs: [] })).rejects.toThrow('once')
        expect(attempt).toHaveBeenCalledOnce()
    })

    it('waits on the clock by default', async () => {
        vi.useFakeTimers()
        const attempt = vi.fn().mockRejectedValueOnce(new Error('later')).mockResolvedValueOnce('now')

        const pending = withRetry(attempt, { delaysMs: [1_000] })
        await vi.advanceTimersByTimeAsync(999)
        expect(attempt).toHaveBeenCalledOnce()
        await vi.advanceTimersByTimeAsync(1)
        expect(await pending).toBe('now')
    })
})
