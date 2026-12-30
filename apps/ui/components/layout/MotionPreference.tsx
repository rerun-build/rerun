'use client'

import { setBatteryReducesMotion, useAppReducedMotion } from '@rerun/ui/motion'
import { MotionConfig } from 'motion/react'
import { useEffect, type ReactNode } from 'react'

import { desktopShell } from '@/lib/desktop-shell/client'

// Before the first render: a window opened on battery never plays its entry animations.
const startingShell = desktopShell('batteryMotion')
if (startingShell?.batteryMotion) setBatteryReducesMotion(startingShell.batteryMotion.reducesMotion)

// motion ignores the system setting unless told otherwise ("never" by default). The Reduce motion switch
// of the workspace menu does not go through here: setReduceMotion skips every motion animation itself,
// mounted ones included.
// Mounted in every window of the desktop app (the dock and the island included), which stop their
// animations while the computer runs on battery unless the person turned that off.
export function MotionPreference({ children }: { children: ReactNode }) {
    useEffect(() => {
        const shell = desktopShell('batteryMotion')
        if (!shell?.batteryMotion) return
        // Catches a change of power source between the page's load and this subscription.
        void shell.batteryMotion.get().then(setBatteryReducesMotion)
        return shell.batteryMotion.onChange(setBatteryReducesMotion)
    }, [])

    // The shell's own pages cannot read the switch: it lives in this page's storage.
    const appReduces = useAppReducedMotion()
    useEffect(() => {
        desktopShell('reduceMotion')?.reduceMotion?.publish(appReduces)
    }, [appReduces])

    return <MotionConfig reducedMotion="user">{children}</MotionConfig>
}
