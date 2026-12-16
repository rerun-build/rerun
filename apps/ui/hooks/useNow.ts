import { useEffect, useState } from 'react'

// `null` keeps the clock still: nothing on screen depends on the time passing.
export function useNow(intervalMs: number | null): number {
    const [now, setNow] = useState(() => Date.now())
    useEffect(() => {
        if (intervalMs === null) return
        const id = setInterval(() => setNow(Date.now()), intervalMs)
        return () => clearInterval(id)
    }, [intervalMs])
    return now
}
