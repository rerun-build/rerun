import { useSyncExternalStore } from 'react'

// A choice kept on this device under one key of localStorage, for `useSyncExternalStore`: `notify`
// tells this window it changed, the storage event carries it to the app's other windows (the desktop
// dock, the notch island). `key === null` is a `localStorage.clear()`.
export function storedPreferenceListeners(storageKey: string) {
    const listeners = new Set<() => void>()

    function subscribe(onChange: () => void) {
        listeners.add(onChange)
        const onStorage = (event: StorageEvent) => {
            if (event.key === storageKey || event.key === null) onChange()
        }
        window.addEventListener('storage', onStorage)
        return () => {
            listeners.delete(onChange)
            window.removeEventListener('storage', onStorage)
        }
    }

    function notify() {
        listeners.forEach(listener => listener())
    }

    return { subscribe, notify }
}

// An on/off choice of Display kept on this device: only the side that differs from the default is written.
export function storedSwitch(storageKey: string, defaultOn: boolean) {
    const { subscribe, notify } = storedPreferenceListeners(storageKey)
    const switched = defaultOn ? 'off' : 'on'

    function read(): boolean {
        try {
            return (localStorage.getItem(storageKey) === switched) !== defaultOn
        } catch {
            return defaultOn
        }
    }

    function set(on: boolean): void {
        try {
            if (on === defaultOn) localStorage.removeItem(storageKey)
            else localStorage.setItem(storageKey, switched)
        } catch {
            return
        }
        notify()
    }

    const useValue = () => useSyncExternalStore(subscribe, read, () => defaultOn)

    return { read, set, useValue }
}
