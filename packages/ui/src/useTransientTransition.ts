'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePrefersReducedMotion } from './motion'

// Briefly turns on a CSS transition (for the length of one action: zoom/recenter, or a framing change
// driven by the host) then cuts it. Pan/drag/wheel call cancel() to stay in direct manipulation,
// without lag. Respects prefers-reduced-motion: animate() becomes a no-op (instant change).
//
// The requested duration is *returned* by the hook, so that the CSS rule and the timer that removes it
// read the same value: a scene move lasts much longer than a click on zoom+, and both go through here.

// Margin between the end of the CSS transition and the removal of the property: removing it exactly at
// the deadline would cut the last frame and make the transform jump to its final value.
const RELEASE_SLACK_MS = 40

export function useTransientTransition(defaultMs = 300) {
    const reducedMotion = usePrefersReducedMotion()
    // null = nothing in flight. A single state carries both the fact of animating *and* the duration,
    // so they cannot diverge within a render.
    const [durationMs, setDurationMs] = useState<number | null>(null)
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

    const clearTimer = () => {
        if (timer.current) {
            clearTimeout(timer.current)
            timer.current = null
        }
    }

    const animate = useCallback(
        (ms: number = defaultMs) => {
            if (reducedMotion || !(ms > 0)) return
            setDurationMs(ms)
            clearTimer()
            timer.current = setTimeout(() => setDurationMs(null), ms + RELEASE_SLACK_MS)
        },
        [defaultMs, reducedMotion]
    )

    const cancel = useCallback(() => {
        clearTimer()
        setDurationMs(null)
    }, [])

    useEffect(() => clearTimer, [])

    return { animating: durationMs !== null, durationMs, animate, cancel }
}
