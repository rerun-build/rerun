import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { armIdleCompaction, cancelIdleCompaction, idleCompactionDelayMs, idleCompactionSettled } from './idle-compaction.js'
import { COMPACTION_IDLE_DELAY_MS } from './compaction/config.js'

describe('the summary of an idle conversation', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it('waits 54 minutes, nine tenths of the hour its cache lives', () => {
        expect(idleCompactionDelayMs()).toBe(COMPACTION_IDLE_DELAY_MS)
        expect(COMPACTION_IDLE_DELAY_MS).toBe(54 * 60 * 1000)
    })

    it('runs once, after the delay', async () => {
        const compact = vi.fn(async () => {})
        armIdleCompaction('a', 's1', compact)
        await vi.advanceTimersByTimeAsync(COMPACTION_IDLE_DELAY_MS - 1)
        expect(compact).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)
        expect(compact).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(COMPACTION_IDLE_DELAY_MS * 2)
        expect(compact).toHaveBeenCalledTimes(1)
    })

    it('is called off by a turn, and armed again from the end of the next one', async () => {
        const first = vi.fn(async () => {})
        const second = vi.fn(async () => {})
        armIdleCompaction('a', 's2', first)
        await vi.advanceTimersByTimeAsync(COMPACTION_IDLE_DELAY_MS / 2)
        cancelIdleCompaction('a', 's2')
        armIdleCompaction('a', 's2', second)
        await vi.advanceTimersByTimeAsync(COMPACTION_IDLE_DELAY_MS)
        expect(first).not.toHaveBeenCalled()
        expect(second).toHaveBeenCalledTimes(1)
    })

    it('keeps one timer per conversation', async () => {
        const one = vi.fn(async () => {})
        const other = vi.fn(async () => {})
        armIdleCompaction('a', 's3', one)
        armIdleCompaction('a', 's4', other)
        cancelIdleCompaction('a', 's3')
        await vi.advanceTimersByTimeAsync(COMPACTION_IDLE_DELAY_MS)
        expect(one).not.toHaveBeenCalled()
        expect(other).toHaveBeenCalledTimes(1)
    })

    it('holds a turn back while the summary is written, a minute at most', async () => {
        let finish!: () => void
        armIdleCompaction('a', 's5', () => new Promise<void>(resolve => (finish = resolve)))
        await vi.advanceTimersByTimeAsync(COMPACTION_IDLE_DELAY_MS)
        let waited = false
        const turn = idleCompactionSettled('a', 's5').then(() => (waited = true))
        await vi.advanceTimersByTimeAsync(30_000)
        expect(waited).toBe(false)
        finish()
        await turn
        expect(waited).toBe(true)

        armIdleCompaction('a', 's6', () => new Promise<void>(() => {}))
        await vi.advanceTimersByTimeAsync(COMPACTION_IDLE_DELAY_MS)
        const stuck = idleCompactionSettled('a', 's6')
        await vi.advanceTimersByTimeAsync(60_000)
        await expect(stuck).resolves.toBeUndefined()
    })

    it('keeps the conversation it was armed for when the summary fails', async () => {
        armIdleCompaction('a', 's7', async () => {
            throw new Error('provider down')
        })
        await vi.advanceTimersByTimeAsync(COMPACTION_IDLE_DELAY_MS)
        await expect(idleCompactionSettled('a', 's7')).resolves.toBeUndefined()
    })
})
