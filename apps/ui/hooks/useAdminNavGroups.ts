'use client'

import { useCallback, useSyncExternalStore } from 'react'

import { storedPreferenceListeners } from '@/lib/stored-preference'

// Which admin sidebar groups the user has folded/unfolded. Only stores the
// deviations from each group's `defaultOpen`, so a group added later keeps its
// intended default instead of inheriting a stale entry.

const STORAGE_KEY = 'rerun-admin-nav-groups'

type GroupState = Record<string, boolean>

function load(): GroupState {
    if (typeof window === 'undefined') return {}
    try {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (!raw) return {}
        return JSON.parse(raw) as GroupState
    } catch {
        return {}
    }
}

const preference = storedPreferenceListeners(STORAGE_KEY)

let current: GroupState | null = null
let writingHere = false

function getSnapshot(): GroupState {
    if (current === null) current = load()
    return current
}

function setState(next: GroupState) {
    current = next
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {}
    writingHere = true
    preference.notify()
    writingHere = false
}

// A change from another window (a write, or the storage cleared) is read again from the storage. This
// window's own keeps what it set, even where the storage refused to save it.
function subscribe(listener: () => void) {
    return preference.subscribe(() => {
        if (!writingHere) current = null
        listener()
    })
}

const SERVER_SNAPSHOT: GroupState = {}

export function useAdminNavGroups() {
    const groups = useSyncExternalStore(subscribe, getSnapshot, () => SERVER_SNAPSHOT)

    const setGroupOpen = useCallback((label: string, open: boolean) => {
        setState({ ...getSnapshot(), [label]: open })
    }, [])

    return { groups, setGroupOpen }
}
