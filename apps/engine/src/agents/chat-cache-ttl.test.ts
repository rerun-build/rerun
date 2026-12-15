import { describe, expect, it } from 'vitest'
import { chatCacheLifetimeMs, chatCacheTtl, pausedLong } from './chat-cache-ttl.js'

const minutes = (n: number) => n * 60 * 1000

describe('the lifetime of the cache of a conversation', () => {
    it('is five minutes while the conversation has not paused longer', () => {
        expect(chatCacheTtl('a', 'quick', false)).toBe('5m')
        expect(chatCacheLifetimeMs('a', 'quick')).toBe(minutes(5))
    })

    it('is the hour once it has, and for a conversation the engine never chose a lifetime for', () => {
        chatCacheTtl('a', 'slow', false)
        expect(chatCacheTtl('a', 'slow', true)).toBe('1h')
        expect(chatCacheLifetimeMs('a', 'slow')).toBe(minutes(60))
        expect(chatCacheLifetimeMs('a', 'on-a-cli')).toBe(minutes(60))
    })

    it('reads the pauses off the runs of the conversation, so a restart loses none', () => {
        const now = Date.parse('2026-12-15T12:00:00Z')
        const run = (start: number, end: number | null) => ({ startedAt: new Date(now - minutes(start)).toISOString(), finishedAt: end === null ? null : new Date(now - minutes(end)).toISOString() })
        expect(pausedLong([], now)).toBe(false)
        expect(pausedLong([run(3, 2), run(1.5, 1)], now)).toBe(false)
        expect(pausedLong([run(1.5, 1), run(20, 19)], now)).toBe(true)
        expect(pausedLong([run(10, 9.5)], now)).toBe(true)
        expect(pausedLong([run(10, 9.5), run(1, null)], now)).toBe(true)
    })
})
