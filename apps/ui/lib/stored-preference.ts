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
