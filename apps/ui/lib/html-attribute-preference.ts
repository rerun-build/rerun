'use client'

import { useSyncExternalStore } from 'react'

type HtmlAttributePreferenceOptions<T extends string> = {
    attribute: string
    storageKey: string
    values: readonly T[]
    fallback: T
}

// A choice of this device written on <html> as an attribute, so CSS reads it from the first paint (a
// bootstrap script puts it back before hydration), and kept in localStorage. The fallback leaves no
// attribute nor key behind. Another window of the app follows through the storage event.
export function htmlAttributePreference<T extends string>({ attribute, storageKey, values, fallback }: HtmlAttributePreferenceOptions<T>) {
    const isValue = (value: string | null): value is T => values.includes(value as T)

    function applied(): T {
        if (typeof document === 'undefined') return fallback
        const value = document.documentElement.getAttribute(attribute)
        return isValue(value) ? value : fallback
    }

    function stored(): T {
        try {
            const value = localStorage.getItem(storageKey)
            return isValue(value) ? value : fallback
        } catch {
            return fallback
        }
    }

    function apply(value: T) {
        if (value === fallback) document.documentElement.removeAttribute(attribute)
        else document.documentElement.setAttribute(attribute, value)
    }

    if (typeof window !== 'undefined') {
        window.addEventListener('storage', event => {
            if (event.key === storageKey || event.key === null) apply(stored())
        })
    }

    const listeners = new Set<() => void>()
    let observer: MutationObserver | null = null

    function subscribe(onChange: () => void) {
        listeners.add(onChange)
        if (!observer) {
            observer = new MutationObserver(() => listeners.forEach(listener => listener()))
            observer.observe(document.documentElement, { attributes: true, attributeFilter: [attribute] })
        }
        return () => {
            listeners.delete(onChange)
            if (listeners.size > 0) return
            observer?.disconnect()
            observer = null
        }
    }

    function use(): T {
        return useSyncExternalStore(subscribe, applied, () => fallback)
    }

    function set(value: T) {
        apply(value)
        try {
            if (value === fallback) localStorage.removeItem(storageKey)
            else localStorage.setItem(storageKey, value)
        } catch {}
    }

    return { use, set }
}
