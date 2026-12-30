'use client'

import { useEffect, useState } from 'react'

import { DOCK_CLOCK_SKEW_MS } from '@/lib/desktop-shell/coworker-dock-notes'

import { deployedBuildChanged, reloadAtMostEvery, VERSION_CHECK_INTERVAL_MS } from './deployed-build'

export const RELOAD_COOLDOWN_MS = 10 * 60_000
// Long enough that a note let go just before is no longer fresh for the reloaded page, which would
// open on it again.
const RELOAD_AFTER_REST_MS = DOCK_CLOCK_SKEW_MS + 5_000

function useDeployedBuildChanged() {
    const [changed, setChanged] = useState(false)
    useEffect(() => {
        if (changed) return
        const interval = window.setInterval(async () => {
            if (await deployedBuildChanged()) setChanged(true)
        }, VERSION_CHECK_INTERVAL_MS)
        return () => window.clearInterval(interval)
    }, [changed])
    return changed
}

/**
 * For the floating windows of the desktop app: each loads its page once and keeps it as long as the app
 * runs, and the app's deploy watcher stays out of them. They find out about a deploy on their own, and
 * reload once they rest.
 */
export function useReloadAtRest(key: string, resting: boolean): void {
    const buildChanged = useDeployedBuildChanged()
    useEffect(() => {
        if (!buildChanged || !resting) return
        const timer = window.setTimeout(() => reloadAtMostEvery(key, RELOAD_COOLDOWN_MS), RELOAD_AFTER_REST_MS)
        return () => window.clearTimeout(timer)
    }, [key, buildChanged, resting])
}
