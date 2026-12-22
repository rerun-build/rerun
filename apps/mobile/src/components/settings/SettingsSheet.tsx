import { router, useNavigation } from 'expo-router'
import type { ReactNode } from 'react'

import { SheetFrame } from '@/components/providers/bits'

// A page of the settings sheet opened straight from elsewhere (the inbox, a banner or a tab of the Home)
// is the first of its sheet: its button closes it. Further in, it goes back.
export function useSettingsPageExit(): { onBack?: () => void; onClose?: () => void } {
    const first = (useNavigation().getState()?.index ?? 0) === 0
    return first ? { onClose: router.back } : { onBack: router.back }
}

export function SettingsSheet({ title, children }: { title: string; children: ReactNode }) {
    return (
        <SheetFrame title={title} {...useSettingsPageExit()}>
            {children}
        </SheetFrame>
    )
}
