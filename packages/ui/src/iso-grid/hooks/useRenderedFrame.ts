'use client'

import { useEffect, useRef, useState } from 'react'

export type RenderedFrame = { width: number; height: number }

// The box a board is actually painted in. It decides the framing, so it is measured rather than
// guessed caller by caller.
//
// clientWidth / clientHeight and never getBoundingClientRect: a scene rendered at its reference size
// then shrunk by a `transform: scale()` (the admin preview), or a dialog animating its own scale on
// open, would yield a transformed rect, hence a wrong zoom, and for the dialog a frame it never has.
//
// Null until something is measured: a box sitting at zero (hidden ancestor) would frame the scene at
// the zoom floor, and the grid never revisits its first camera.
export function useRenderedFrame() {
    const ref = useRef<HTMLDivElement>(null)
    const [frame, setFrame] = useState<RenderedFrame | null>(null)

    useEffect(() => {
        const element = ref.current
        if (!element) return
        const measure = () => {
            const { clientWidth, clientHeight } = element
            if (clientWidth > 0 && clientHeight > 0) setFrame({ width: clientWidth, height: clientHeight })
        }
        measure()
        const observer = new ResizeObserver(measure)
        observer.observe(element)
        return () => observer.disconnect()
    }, [])

    return { ref, frame }
}
