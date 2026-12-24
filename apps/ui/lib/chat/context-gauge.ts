'use client'

import { useSyncExternalStore } from 'react'

import { storedPreferenceListeners } from '@/lib/stored-preference'

// Whether the message box shows how full the conversation's context is. Off unless switched on in
// Display, kept on this device. The ring of the subscription's usage around the model stays either way.
const STORAGE_KEY = 'rerun:context-gauge'

const { subscribe, notify } = storedPreferenceListeners(STORAGE_KEY)

export function readContextGauge(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEY) === 'on'
    } catch {
        return false
    }
}

export function setContextGauge(shown: boolean): void {
    try {
        if (shown) localStorage.setItem(STORAGE_KEY, 'on')
        else localStorage.removeItem(STORAGE_KEY)
    } catch {
        return
    }
    notify()
}

export function useContextGauge(): boolean {
    return useSyncExternalStore(subscribe, readContextGauge, () => false)
}
