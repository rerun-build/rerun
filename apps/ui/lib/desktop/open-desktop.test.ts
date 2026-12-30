import { afterEach, describe, expect, it, vi } from 'vitest'

import { openDesktop } from './open-desktop'

describe('openDesktop', () => {
    afterEach(() => {
        vi.useRealTimers()
        vi.restoreAllMocks()
    })

    it('waits past the 45 s a machine may take to start its screen, then says it is out of reach', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))))
        let answer: unknown
        void openDesktop('agent-1', 'watch').then(opened => (answer = opened))
        await vi.advanceTimersByTimeAsync(46_000)
        expect(answer).toBeUndefined()
        await vi.advanceTimersByTimeAsync(5_000)
        expect(answer).toEqual({ ok: false, error: '', code: 'desktopUnreachable' })
    })

    it('drops its request as soon as nobody waits for the screen, without a warning', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))))
        const leaving = new AbortController()
        const opening = openDesktop('agent-1', 'watch', leaving.signal)
        expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(false)
        leaving.abort()
        expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true)
        await expect(opening).resolves.toMatchObject({ ok: false })
        expect(warn).not.toHaveBeenCalled()
    })
})
