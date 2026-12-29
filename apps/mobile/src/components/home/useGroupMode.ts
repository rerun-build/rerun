import { bestEffort } from '@rerun/contracts'
import * as SecureStore from 'expo-secure-store'
import { useEffect } from 'react'

import { moduleStore } from '@/lib/module-store'

export type GroupMode = 'recent' | 'box'

const GROUP_KEY = 'rerun.home-group'

function readChoice(): GroupMode | null {
    try {
        const stored = SecureStore.getItem(GROUP_KEY)
        return stored === 'box' || stored === 'recent' ? stored : null
    } catch {
        return null
    }
}

// Shared by the Home and the Preferences sheet above it: a choice made in the sheet regroups the Home
// underneath before the sheet closes. `suggested` is the Home's last suggestion, for the sheet, which has
// no board of its own, to show what the Home lists.
const store = moduleStore<{ chosen: GroupMode | null; suggested: GroupMode }>(() => ({ chosen: readChoice(), suggested: 'recent' }))

// How the Home lists the coworkers: the person's choice, kept on the device from one launch to the
// next, else the way the Home suggests for its board.
export function useGroupMode(suggestion?: GroupMode): [GroupMode, (mode: GroupMode) => void] {
    const { chosen, suggested } = store.useValue()

    useEffect(() => {
        if (!suggestion || suggestion === store.get().suggested) return
        store.set({ ...store.get(), suggested: suggestion })
    }, [suggestion])

    const choose = (next: GroupMode) => {
        store.set({ ...store.get(), chosen: next })
        bestEffort(SecureStore.setItemAsync(GROUP_KEY, next), 'home-group.save')
    }

    return [chosen ?? suggestion ?? suggested, choose]
}
