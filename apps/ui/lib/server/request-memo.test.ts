import { describe, expect, it, vi } from 'vitest'
import { memoizedPerRequest, withRequestMemo } from './request-memo'

describe('memoizedPerRequest', () => {
    it('runs once per argument inside a request', async () => {
        const read = vi.fn(async (id: number) => ({ id }))
        const memoized = memoizedPerRequest(read)
        await withRequestMemo(async () => {
            const [a, b, c] = await Promise.all([memoized(1), memoized(1), memoized(2)])
            expect(a).toBe(b)
            expect(c).toEqual({ id: 2 })
        })
        expect(read).toHaveBeenCalledTimes(2)
    })

    it('never shares a result between two requests', async () => {
        const read = vi.fn(async () => Symbol('session'))
        const memoized = memoizedPerRequest(read)
        const first = await withRequestMemo(() => memoized())
        const second = await withRequestMemo(() => memoized())
        expect(first).not.toBe(second)
    })

    it('runs every time outside a request scope', async () => {
        const read = vi.fn(async () => 1)
        const memoized = memoizedPerRequest(read)
        await memoized()
        await memoized()
        expect(read).toHaveBeenCalledTimes(2)
    })
})
