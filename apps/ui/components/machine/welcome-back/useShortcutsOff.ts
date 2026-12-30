'use client'

import { useLayoutEffect, useRef } from 'react'

// Keeps every key from the app's shortcuts while `off`, and leaves the browser its own (reload, zoom).
// The listener is there from the first layout, on or not: the app adds its own later, in effects, and
// the first one on the window is the one that can stop the others.
export function useShortcutsOff(off: boolean) {
    const held = useRef(off)
    useLayoutEffect(() => {
        held.current = off
    }, [off])

    useLayoutEffect(() => {
        const hold = (event: KeyboardEvent) => {
            if (!held.current) return
            event.stopImmediatePropagation()
            // The browser closes a modal on Escape.
            if (event.key === 'Escape') event.preventDefault()
        }
        window.addEventListener('keydown', hold, true)
        return () => window.removeEventListener('keydown', hold, true)
    }, [])
}
