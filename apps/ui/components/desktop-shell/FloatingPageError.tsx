'use client'

import { useEffect, type ReactNode } from 'react'

import { reloadAtMostEvery } from '@/components/deploy-update/deployed-build'
import { RELOAD_COOLDOWN_MS } from '@/components/deploy-update/useReloadAtRest'

const RETRY_MS = 30_000
const reported = new Set<string>()
// Kept out of the component: React mounts it anew each time drawing the page fails again.
let triedAt = -Infinity

// A boundary keeps the error to itself: thrown again to the window, it reaches the error tracking.
function reportOnce(error: Error) {
    if (reported.has(error.message)) return
    reported.add(error.message)
    reportError(error)
}

/**
 * What a transparent window of the desktop app shows once its page failed: nothing. Only the page can
 * give back the clicks its whole window took, so it does it here, then tries to come back.
 * `children` is the empty page, whose marker keeps the window transparent. `release` is stable.
 */
export function FloatingPageError({ error, reset, release, reloadKey, children }: { error: Error; reset: () => void; release: () => void; reloadKey: string; children: ReactNode }) {
    useEffect(() => {
        release()
        reportOnce(error)
    }, [error, release])

    // Drawing again comes first: the apps that predate `loadedOwnPage` refuse the dock's reload, and
    // leave the island deaf to the mouse after its own.
    useEffect(() => {
        const interval = window.setInterval(() => {
            const failedAgain = Date.now() - triedAt < RETRY_MS * 2
            triedAt = Date.now()
            if (failedAgain) reloadAtMostEvery(reloadKey, RELOAD_COOLDOWN_MS)
            reset()
        }, RETRY_MS)
        return () => window.clearInterval(interval)
    }, [reset, reloadKey])

    return children
}
