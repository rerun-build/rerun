'use client'

import type { DesktopLinkTarget } from '@rerun/contracts'
import { useSyncExternalStore } from 'react'

import { storedPreferenceListeners } from '@/lib/stored-preference'

// Where a link of the chat opens on the web: a new tab of the browser (the default) or Rerun's browser
// window. Kept on this device, like the size of the chat's text. The desktop app keeps its own choice.
const STORAGE_KEY = 'rerun:link-target'

const { subscribe, notify } = storedPreferenceListeners(STORAGE_KEY)

export function readLinkTarget(): DesktopLinkTarget {
    try {
        return localStorage.getItem(STORAGE_KEY) === 'app' ? 'app' : 'browser'
    } catch {
        return 'browser'
    }
}

export function setLinkTarget(target: DesktopLinkTarget): void {
    try {
        if (target === 'app') localStorage.setItem(STORAGE_KEY, 'app')
        else localStorage.removeItem(STORAGE_KEY)
    } catch {
        return
    }
    notify()
}

export function useLinkTarget(): DesktopLinkTarget {
    return useSyncExternalStore(subscribe, readLinkTarget, () => 'browser')
}
