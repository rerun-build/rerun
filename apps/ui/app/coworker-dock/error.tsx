'use client'

import { FloatingPageError } from '@/components/desktop-shell/FloatingPageError'
import { desktopShell } from '@/lib/desktop-shell/client'

function release() {
    const dock = desktopShell('coworkerDock')?.coworkerDock
    if (desktopShell('coworkerDockNotes') && dock?.setInteractiveRegions) dock.setInteractiveRegions(false, [])
    else dock?.setInteractive(false)
    dock?.setFocusable?.(false)
}

export default function CoworkerDockError({ error, reset }: { error: Error; reset: () => void }) {
    return (
        <FloatingPageError error={error} reset={reset} release={release} reloadKey="coworker-dock-recovered-at">
            <main data-coworker-dock className="h-dvh" />
        </FloatingPageError>
    )
}
