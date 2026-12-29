'use client'

import { useLayoutEffect, useState, type RefObject } from 'react'

export type ElementSize = { width: number; height: number }

const UNMEASURED: ElementSize = { width: 0, height: 0 }

// The size of the content of `ref`, followed as it changes. `initial` is what the first render reads,
// before anything is measured. The ref must be on the same element for as long as `enabled` holds.
export function useElementSize(ref: RefObject<Element | null>, { initial = UNMEASURED, enabled = true }: { initial?: ElementSize; enabled?: boolean } = {}): ElementSize {
    const [size, setSize] = useState(initial)

    useLayoutEffect(() => {
        const element = ref.current
        if (!element || !enabled) return
        const observer = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect
            setSize(held => (held.width === width && held.height === height ? held : { width, height }))
        })
        observer.observe(element)
        return () => observer.disconnect()
    }, [ref, enabled])

    return size
}
