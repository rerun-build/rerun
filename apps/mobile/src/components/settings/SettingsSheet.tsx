import { router, useNavigation } from 'expo-router'
import type { ReactNode } from 'react'

import { SheetFrame } from '@/components/providers/bits'

// A page of the settings sheet. Opened straight from elsewhere (the inbox, a banner of the Home), it
// is the first of its sheet: its button closes it.
export function SettingsSheet({ title, children }: { title: string; children: ReactNode }) {
    const first = (useNavigation().getState()?.index ?? 0) === 0
    return (
        <SheetFrame title={title} onBack={first ? undefined : router.back} onClose={first ? router.back : undefined}>
            {children}
        </SheetFrame>
    )
}
