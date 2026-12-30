import { bestEffort } from '@rerun/contracts'
import * as SecureStore from 'expo-secure-store'
import { useEffect } from 'react'

import { moduleStore } from '@/lib/module-store'

// `conversations`: every coworker's conversations in one list, instead of the coworkers. Only ever picked
// by the person, never suggested.
export type GroupMode = SuggestedGroup | 'conversations'
export type SuggestedGroup = 'recent' | 'box'

const MODES: readonly string[] = ['recent', 'box', 'conversations'] satisfies GroupMode[]

const GROUP_KEY = 'rerun.home-group'

function readChoice(): GroupMode | null {
    try {
        const stored = SecureStore.getItem(GROUP_KEY)
        return stored && MODES.includes(stored) ? (stored as GroupMode) : null
    } catch {
        return null
    }
}

// Shared by the Home and the Preferences sheet above it: a choice made in the sheet regroups the Home
// underneath before the sheet closes. `suggested` is the Home's last suggestion, for the sheet, which has
// no board of its own, to show what the Home lists.
const store = moduleStore<{ chosen: GroupMode | null; suggested: SuggestedGroup }>(() => ({ chosen: readChoice(), suggested: 'recent' }))

// How the Home lists the coworkers: the person's choice, kept on the device from one launch to the
// next, else the way the Home suggests for its board.
export function useGroupMode(suggestion?: SuggestedGroup): [GroupMode, (mode: GroupMode) => void] {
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
