import { bestEffort } from '@rerun/contracts'
import { create } from 'zustand'

import { snoozeMobileAppNudgeAction } from '@/app/api/_actions/mobile-app-nudge.actions'
import { readBootPart } from '@/lib/boot/read-boot-part'
import { nudgeSnooze, nudgeSnoozedUntil, type MobileAppNudgeState } from '@/lib/mobile-app'

type MobileAppState = {
    open: boolean
    openMobileApp: () => void
    setOpen: (open: boolean) => void
    // Null until the hub answered, and for good when it could not: nothing is offered without it.
    nudge: MobileAppNudgeState | null
    loadNudge: () => void
    snoozeNudge: () => void
}

let nudgeRequested = false

export const useMobileAppStore = create<MobileAppState>((set, get) => ({
    open: false,
    openMobileApp: () => set({ open: true }),
    setOpen: open => set({ open }),
    nudge: null,
    loadNudge: () => {
        if (nudgeRequested) return
        nudgeRequested = true
        readBootPart('mobileNudge').then(
            nudge => set({ nudge }),
            err => console.warn('[mobile-app] could not read whether the app was used', err),
        )
    },
    snoozeNudge: () => {
        const nudge = get().nudge
        if (!nudge) return
        set({ nudge: { ...nudge, snoozedUntil: nudgeSnoozedUntil(nudgeSnooze(new Date())) } })
        bestEffort(snoozeMobileAppNudgeAction(), 'mobile-app.snooze-nudge')
    },
}))
