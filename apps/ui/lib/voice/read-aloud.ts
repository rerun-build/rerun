'use client'

import { useSyncExternalStore } from 'react'

import { storedPreferenceListeners } from '@/lib/stored-preference'

// Whether each new reply of a coworker is read aloud as it arrives. Off unless switched on in
// Display, kept on this device.
const STORAGE_KEY = 'rerun:read-aloud'

const { subscribe, notify } = storedPreferenceListeners(STORAGE_KEY)

function readReadAloud(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEY) === 'on'
    } catch {
        return false
    }
}

export function setReadAloud(on: boolean): void {
    try {
        if (on) localStorage.setItem(STORAGE_KEY, 'on')
        else localStorage.removeItem(STORAGE_KEY)
    } catch {
        return
    }
    notify()
}

export function useReadAloud(): boolean {
    return useSyncExternalStore(subscribe, readReadAloud, () => false)
}
