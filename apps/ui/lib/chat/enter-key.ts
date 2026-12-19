'use client'

import { useSyncExternalStore } from 'react'

import { isSendNowKey } from '@/lib/chat/queued-message'
import { storedPreferenceListeners } from '@/lib/stored-preference'

// What Enter does in a message box of the chat: send it (the default), or start a new line, ⌘↵ (Ctrl+↵
// elsewhere) then sending. Kept on this device, like the size of the chat's text.
export const ENTER_KEY_MODES = ['send', 'newline'] as const

export type EnterKeyMode = (typeof ENTER_KEY_MODES)[number]

const STORAGE_KEY = 'rerun:enter-key'

const { subscribe, notify } = storedPreferenceListeners(STORAGE_KEY)

export function readEnterKey(): EnterKeyMode {
    try {
        return localStorage.getItem(STORAGE_KEY) === 'newline' ? 'newline' : 'send'
    } catch {
        return 'send'
    }
}

export function setEnterKey(mode: EnterKeyMode): void {
    try {
        if (mode === 'newline') localStorage.setItem(STORAGE_KEY, 'newline')
        else localStorage.removeItem(STORAGE_KEY)
    } catch {
        return
    }
    notify()
}

export function useEnterKey(): EnterKeyMode {
    return useSyncExternalStore(subscribe, readEnterKey, () => 'send')
}

/** Whether this key sends what is written, rather than leaving it to the field (a new line). */
export function isComposerSendKey(event: Parameters<typeof isSendNowKey>[0], mode: EnterKeyMode): boolean {
    if (mode === 'newline') return isSendNowKey(event)
    return event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing
}
