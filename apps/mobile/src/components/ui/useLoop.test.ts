import { renderHook } from '@testing-library/react-native'
import { Animated } from 'react-native'

import { useLoop } from './useLoop'

const read = (value: unknown) => (value as { __getValue: () => number }).__getValue()

describe('loops of one duration', () => {
    let clock!: Animated.Value
    const starts: number[] = []
    const stop = jest.fn()

    beforeEach(() => {
        starts.length = 0
        stop.mockReset()
        jest.spyOn(Animated, 'timing').mockImplementation(value => {
            clock = value as Animated.Value
            return { start: jest.fn(), stop: jest.fn(), reset: jest.fn() }
        })
        jest.spyOn(Animated, 'loop').mockImplementation(() => ({ start: () => void starts.push(read(clock)), stop, reset: jest.fn() }))
    })
    afterEach(() => jest.restoreAllMocks())

    it('keep their distance whenever they come and however late a lap starts again', async () => {
        const first = await renderHook(() => useLoop(1000, 0.2))
        clock.setValue(0.5)
        const second = await renderHook(() => useLoop(1000, 0.6))
        expect(starts).toEqual([0])

        for (const now of [0, 0.3, 0.5, 0.9]) {
            clock.setValue(now)
            expect(read(first.result.current)).toBeCloseTo((now + 0.2) % 1)
            expect(read(second.result.current)).toBeCloseTo((now + 0.6) % 1)
        }
        await first.unmount()
        await second.unmount()
    })

    it('run until the last one leaves, then from the start again', async () => {
        const first = await renderHook(() => useLoop(1000))
        const second = await renderHook(() => useLoop(1000, 0.5))
        await first.unmount()
        expect(stop).not.toHaveBeenCalled()
        clock.setValue(1)
        await second.unmount()
        expect(stop).toHaveBeenCalledTimes(1)

        const third = await renderHook(() => useLoop(1000))
        expect(starts).toEqual([0, 0])
        await third.unmount()
    })
})
