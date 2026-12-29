import { useSyncExternalStore } from 'react'

// One value shared by every screen that shows it, kept by the module for as long as the app runs.
// `read` gives the first value, on the first look rather than at import. `onSubscribe` runs each time
// a screen starts to listen: a value the phone reads asynchronously is loaded there.
export function moduleStore<T>(read: () => T, onSubscribe?: () => void) {
    let held: { value: T } | null = null
    const listeners = new Set<() => void>()

    const get = (): T => (held ??= { value: read() }).value

    function set(next: T) {
        held = { value: next }
        listeners.forEach(listener => listener())
    }

    function subscribe(listener: () => void) {
        listeners.add(listener)
        onSubscribe?.()
        return () => {
            listeners.delete(listener)
        }
    }

    return { get, set, useValue: (): T => useSyncExternalStore(subscribe, get) }
}
