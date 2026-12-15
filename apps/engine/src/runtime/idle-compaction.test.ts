import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { armIdleCompaction, cancelIdleCompaction, idleCompactionDelayMs, idleCompactionSettled } from './idle-compaction.js'
import { chatCacheTtl } from '../agents/chat-cache-ttl.js'

// A conversation that has not paused past four minutes: its cache lives five.
const COMPACTION_IDLE_DELAY_MS = 3.5 * 60 * 1000

describe('the summary of an idle conversation', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        for (let i = 1; i <= 7; i++) chatCacheTtl('a', `s${i}`, false)
    })
    afterEach(() => vi.useRealTimers())

    it('waits nine tenths of the lifetime of the conversation’s cache, less a minute', () => {
        chatCacheTtl('a', 'quick', false)
        expect(idleCompactionDelayMs('a', 'quick')).toBe(3.5 * 60 * 1000)
        expect(idleCompactionDelayMs('a', 'slow')).toBe(53 * 60 * 1000)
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
