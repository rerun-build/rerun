'use client'

import { useSyncExternalStore } from 'react'

import { CHAT_TEXT_SIZE_ATTRIBUTE, CHAT_TEXT_SIZE_STORAGE_KEY, CHAT_TEXT_SIZES, type ChatTextSize } from './chat-text-size-keys'

function isChatTextSize(value: string | null): value is ChatTextSize {
    return CHAT_TEXT_SIZES.includes(value as ChatTextSize)
}

function appliedSize(): ChatTextSize {
    if (typeof document === 'undefined') return 'default'
    const value = document.documentElement.getAttribute(CHAT_TEXT_SIZE_ATTRIBUTE)
    return isChatTextSize(value) ? value : 'default'
}

function storedSize(): ChatTextSize {
    try {
        const value = localStorage.getItem(CHAT_TEXT_SIZE_STORAGE_KEY)
        return isChatTextSize(value) ? value : 'default'
    } catch {
        return 'default'
    }
}

function applySize(size: ChatTextSize) {
    if (size === 'default') document.documentElement.removeAttribute(CHAT_TEXT_SIZE_ATTRIBUTE)
    else document.documentElement.setAttribute(CHAT_TEXT_SIZE_ATTRIBUTE, size)
}

if (typeof window !== 'undefined') {
    window.addEventListener('storage', event => {
        if (event.key === CHAT_TEXT_SIZE_STORAGE_KEY || event.key === null) applySize(storedSize())
    })
}

const listeners = new Set<() => void>()
let observer: MutationObserver | null = null

function subscribe(onChange: () => void) {
    listeners.add(onChange)
    if (!observer) {
        observer = new MutationObserver(() => listeners.forEach(listener => listener()))
        observer.observe(document.documentElement, { attributes: true, attributeFilter: [CHAT_TEXT_SIZE_ATTRIBUTE] })
    }
    return () => {
        listeners.delete(onChange)
        if (listeners.size > 0) return
        observer?.disconnect()
        observer = null
    }
}

export function useChatTextSize(): ChatTextSize {
    return useSyncExternalStore(subscribe, appliedSize, () => 'default')
}

export function setChatTextSize(size: ChatTextSize) {
    applySize(size)
    try {
        if (size === 'default') localStorage.removeItem(CHAT_TEXT_SIZE_STORAGE_KEY)
        else localStorage.setItem(CHAT_TEXT_SIZE_STORAGE_KEY, size)
    } catch {}
}
