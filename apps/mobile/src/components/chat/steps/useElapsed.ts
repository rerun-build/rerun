import { elapsedSince } from '@rerun/contracts'
import { useEffect, useRef, useState } from 'react'

// The web's `useElapsed` (packages/ui/src/primitives/use-elapsed.ts): a clock that starts when the
// step runs, holds its final value once it stops, and stays undefined for a step that was already
// done when it mounted, so a transcript read later shows no stray timer.
export function useElapsed(active: boolean): number | undefined {
    const [seconds, setSeconds] = useState<number | undefined>(undefined)
    const [wasActive, setWasActive] = useState(false)
    const startRef = useRef<number | null>(null)

    if (active !== wasActive) {
        setWasActive(active)
        if (active) setSeconds(0)
    }

    useEffect(() => {
        if (active) {
            const start = Date.now()
            startRef.current = start
            const id = setInterval(() => setSeconds(elapsedSince(start)), 100)
            return () => clearInterval(id)
        }
        if (startRef.current !== null) {
            setSeconds(Math.max(0.1, elapsedSince(startRef.current)))
            startRef.current = null
        }
    }, [active])

    return seconds
}
