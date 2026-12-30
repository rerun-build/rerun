import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { HubReadError } from './read-error'
import { readUntilAnswered } from './read-until-answered'

// The tabs of the Chief of Staff's card open on a read made once: abandoned after 15 s, it left the card
// without its tabs until a reload (RER-1951).

describe('readUntilAnswered', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        vi.spyOn(console, 'warn').mockImplementation(() => {})
    })
    afterEach(() => {
        vi.useRealTimers()
        vi.restoreAllMocks()
    })

    it('asks again, further apart, until the hub answers', async () => {
        const read = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('no answer')).mockRejectedValueOnce(new Error('no answer')).mockResolvedValue('card')
        const onAnswer = vi.fn()
        readUntilAnswered(read, 'card', onAnswer)

        await vi.advanceTimersByTimeAsync(3_000)
        expect(read).toHaveBeenCalledTimes(2)
        await vi.advanceTimersByTimeAsync(5_999)
        expect(read).toHaveBeenCalledTimes(2)
        await vi.advanceTimersByTimeAsync(1)

        expect(onAnswer.mock.calls).toEqual([['card']])
        await vi.advanceTimersByTimeAsync(600_000)
        expect(read).toHaveBeenCalledTimes(3)
    })

    it('leaves a refusal alone', async () => {
        const read = vi.fn(() => Promise.reject(new HubReadError('card', 'adminsOnly')))
        readUntilAnswered(read, 'card', vi.fn())
        await vi.advanceTimersByTimeAsync(600_000)
        expect(read).toHaveBeenCalledTimes(1)
    })

    it('neither asks nor answers once stopped', async () => {
        const failing = vi.fn(() => Promise.reject(new Error('no answer')))
        const stop = readUntilAnswered(failing, 'card', vi.fn())
        await vi.advanceTimersByTimeAsync(0)
        stop()
        await vi.advanceTimersByTimeAsync(600_000)
        expect(failing).toHaveBeenCalledTimes(1)

        const onAnswer = vi.fn()
        readUntilAnswered(() => Promise.resolve('late'), 'card', onAnswer)()
        await vi.advanceTimersByTimeAsync(0)
        expect(onAnswer).not.toHaveBeenCalled()
    })
})
