'use client'

import { bestEffort } from '@rerun/contracts'
import { useEffect, useState } from 'react'

// A surface loaded the first time it opens and kept mounted after, so it can still animate out. Its
// code is fetched while the browser is idle once the page has settled, so the first open does not
// wait on the network either.
export function useLazyMount(open: boolean, preload: () => Promise<unknown>): boolean {
    const [opened, setOpened] = useState(open)
    if (open && !opened) setOpened(true)
    useEffect(() => {
        if (opened) return
        const warm = () => bestEffort(preload(), 'a surface did not preload')
        if (typeof window.requestIdleCallback === 'function') {
            const id = window.requestIdleCallback(warm, { timeout: PRELOAD_DEADLINE_MS })
            return () => window.cancelIdleCallback(id)
        }
        const timer = setTimeout(warm, PRELOAD_DEADLINE_MS)
        return () => clearTimeout(timer)
    }, [opened, preload])
    return opened || open
}

const PRELOAD_DEADLINE_MS = 8000
