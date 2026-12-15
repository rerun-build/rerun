'use client'

import { bestEffort } from '@rerun/contracts'
import { useEffect, useState } from 'react'

// A surface loaded the first time it opens and kept mounted after, so it can still animate out. Its
// code is fetched when the browser is really idle, so the first open does not wait on the network
// either. No deadline: forced in while the board still loads, on a slow machine, it was a second of
// long tasks in front of the first clicks.
export function useLazyMount(open: boolean, preload: () => Promise<unknown>): boolean {
    const [opened, setOpened] = useState(open)
    if (open && !opened) setOpened(true)
    useEffect(() => {
        if (opened) return
        if (typeof window.requestIdleCallback !== 'function') return
        const id = window.requestIdleCallback(() => bestEffort(preload(), 'a surface did not preload'))
        return () => window.cancelIdleCallback(id)
    }, [opened, preload])
    return opened || open
}
