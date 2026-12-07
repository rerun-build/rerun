'use client'

import { useEffect, useRef, useState } from 'react'

export { formatElapsed } from '@rerun/contracts'

/**
 * Live timer: starts when `active` becomes true, ticks every second, and freezes the exact final
 * duration when `active` goes back to false. Returns `undefined` until it has ever run (historical
 * messages already finished at mount: no stray timer).
 */
export function useElapsed(active: boolean): number | undefined {
    const [seconds, setSeconds] = useState<number | undefined>(undefined)
    const startRef = useRef<number | null>(null)

    useEffect(() => {
        if (active) {
            const start = Date.now()
            startRef.current = start
            setSeconds(0)
            // Ticks every 100ms: below 10s tenths are shown (a sense of speed), beyond that it falls back to
            // whole seconds, and since the value then changes only every second, React dedupes the identical
            // setState calls (no re-render).
            const id = setInterval(() => setSeconds(tick(start)), 100)
            return () => clearInterval(id)
        }
        // Frozen: exact final duration at the moment of stopping, kept on screen.
        if (startRef.current !== null) {
            setSeconds(Math.max(0.1, tick(startRef.current)))
            startRef.current = null
        }
    }, [active])

    return seconds
}

/** Tenths below 10s, whole seconds beyond. */
function tick(start: number): number {
    const e = (Date.now() - start) / 1000
    return e < 10 ? Math.floor(e * 10) / 10 : Math.floor(e)
}
