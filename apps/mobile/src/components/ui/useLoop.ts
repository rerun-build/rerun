import { useEffect, useMemo } from 'react'
import { Animated, Easing } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'

type LoopClock = { value: Animated.Value; lap: Animated.CompositeAnimation | null; riders: number }

const clocks = new Map<number, LoopClock>()

function clockOf(duration: number): LoopClock {
    const known = clocks.get(duration)
    if (known) return known
    const clock = { value: new Animated.Value(0), lap: null, riders: 0 }
    clocks.set(duration, clock)
    return clock
}

function ride(duration: number) {
    const clock = clockOf(duration)
    clock.riders += 1
    if (clock.riders === 1) {
        // A native loop starts every lap from the value it finds: left at 1, it would run from 1 to 1.
        clock.value.setValue(0)
        clock.lap = Animated.loop(Animated.timing(clock.value, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true }))
        clock.lap.start()
    }
    return () => {
        clock.riders -= 1
        if (clock.riders === 0) clock.lap?.stop()
    }
}

/**
 * A value that runs evenly from 0 to 1 again and again on the native driver, `phase` (0 to 1) ahead of the
 * others of its duration. They all read one clock: a loop of its own starts each lap on the frame after the
 * last one ended, so a frozen frame or a stay in the background would set every loop on screen in unison
 * for good. Under reduced motion it holds still at its phase.
 *
 * Call it in the component that draws the moving view: a value nothing draws any more stops by itself.
 */
export function useLoop(duration: number, phase = 0) {
    const running = !useReducedMotion()
    useEffect(() => (running ? ride(duration) : undefined), [running, duration])
    return useMemo(() => Animated.modulo(Animated.add(running ? clockOf(duration).value : new Animated.Value(0), phase), 1), [running, duration, phase])
}
