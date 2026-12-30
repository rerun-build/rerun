'use client'

import { useSyncExternalStore } from 'react'

import { storedPreferenceListeners } from '@/lib/stored-preference'

// What a line of the Classic view's list is: a coworker, or a conversation with whose it is. Picked once in
// Display, kept on this device.
export const SIDEBAR_LISTS = ['coworkers', 'conversations'] as const
export type SidebarList = (typeof SIDEBAR_LISTS)[number]

const STORAGE_KEY = 'rerun:sidebar-list'

const { subscribe, notify } = storedPreferenceListeners(STORAGE_KEY)

function readSidebarList(): SidebarList {
    try {
        return localStorage.getItem(STORAGE_KEY) === 'conversations' ? 'conversations' : 'coworkers'
    } catch {
        return 'coworkers'
    }
}

export function setSidebarList(list: SidebarList): void {
    try {
        if (list === 'coworkers') localStorage.removeItem(STORAGE_KEY)
        else localStorage.setItem(STORAGE_KEY, list)
    } catch {
        return
    }
    notify()
}

export function useSidebarList(): SidebarList {
    return useSyncExternalStore(subscribe, readSidebarList, () => 'coworkers')
}
