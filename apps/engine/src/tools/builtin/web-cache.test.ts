import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionWebCache } from './web-cache.js'

const always = () => true

describe('the web answers of a conversation', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it('answers the same request again without asking for 20 minutes', async () => {
        const cache = sessionWebCache('a', 'hit')
        const load = vi.fn(async () => 'page')
        expect(await cache.read('fetch x', always, load)).toBe('page')
        vi.advanceTimersByTime(3 * 60 * 1000)
        expect(await cache.read('fetch x', always, load)).toBe('[The same answer as 3 minutes ago in this conversation: what it reads may have changed since.]\npage')
        expect(load).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(17 * 60 * 1000)
        await cache.read('fetch x', always, load)
        expect(load).toHaveBeenCalledTimes(2)
    })

    it('asks once for two requests made at once', async () => {
        const cache = sessionWebCache('a', 'together')
        const load = vi.fn(async () => 'page')
        await Promise.all([cache.read('fetch y', always, load), cache.read('fetch y', always, load)])
        expect(load).toHaveBeenCalledTimes(1)
    })

    it('keeps no failure, and nothing from one conversation to another', async () => {
        const cache = sessionWebCache('a', 'miss')
        const failing = vi.fn(async () => 'Search failed: timeout')
        await cache.read('search z', text => !text.startsWith('Search failed'), failing)
        await cache.read('search z', text => !text.startsWith('Search failed'), failing)
        expect(failing).toHaveBeenCalledTimes(2)

        const thrown = vi.fn(async () => {
            throw new Error('aborted')
        })
        await expect(cache.read('fetch w', always, thrown)).rejects.toThrow('aborted')
        await expect(cache.read('fetch w', always, thrown)).rejects.toThrow('aborted')
        expect(thrown).toHaveBeenCalledTimes(2)

        const other = vi.fn(async () => 'page')
        await sessionWebCache('a', 'one').read('fetch v', always, other)
        await sessionWebCache('a', 'two').read('fetch v', always, other)
        expect(other).toHaveBeenCalledTimes(2)
    })
})
