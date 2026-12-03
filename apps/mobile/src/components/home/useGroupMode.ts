import * as SecureStore from 'expo-secure-store'
import { useEffect, useSyncExternalStore } from 'react'

export type GroupMode = 'recent' | 'box'

const GROUP_KEY = 'rerun.home-group'

// Shared by the Home and the Preferences sheet above it: a choice made in the sheet regroups the Home
// underneath before the sheet closes. `undefined` until the device's choice is read, null when none was made.
let chosen: GroupMode | null | undefined
// The Home's last suggestion, for the sheet, which has no board of its own, to show what the Home lists.
let suggested: GroupMode = 'recent'
const listeners = new Set<() => void>()

function publish() {
    listeners.forEach(listener => listener())
}

function readChoice(): GroupMode | null {
    if (chosen !== undefined) return chosen
    try {
        const stored = SecureStore.getItem(GROUP_KEY)
        chosen = stored === 'box' || stored === 'recent' ? stored : null
    } catch {
        chosen = null
    }
    return chosen
}

function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

// How the Home lists the coworkers: the person's choice, kept on the device from one launch to the
// next, else the way the Home suggests for its board.
export function useGroupMode(suggestion?: GroupMode): [GroupMode, (mode: GroupMode) => void] {
    const mode = useSyncExternalStore(subscribe, () => readChoice() ?? suggestion ?? suggested)

    useEffect(() => {
        if (!suggestion || suggestion === suggested) return
        suggested = suggestion
        publish()
    }, [suggestion])

    const choose = (next: GroupMode) => {
        chosen = next
        publish()
        SecureStore.setItemAsync(GROUP_KEY, next).catch(() => {})
    }

    return [mode, choose]
}
