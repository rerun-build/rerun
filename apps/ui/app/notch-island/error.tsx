'use client'

import { FloatingPageError } from '@/components/desktop-shell/FloatingPageError'
import { desktopShell } from '@/lib/desktop-shell/client'

function release() {
    const island = desktopShell('notchIsland')?.notchIsland
    island?.setInteractive(false)
    island?.setFocusable(false)
}

export default function NotchIslandError({ error, reset }: { error: Error; reset: () => void }) {
    return (
        <FloatingPageError error={error} reset={reset} release={release} reloadKey="notch-island-recovered-at">
            <main data-notch-island className="h-dvh" />
        </FloatingPageError>
    )
}
