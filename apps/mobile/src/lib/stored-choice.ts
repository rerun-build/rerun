import { bestEffort } from '@rerun/contracts'
import * as SecureStore from 'expo-secure-store'
import { useSyncExternalStore } from 'react'

// A choice kept on the phone under one key, read once per launch on its first use, for
// `useSyncExternalStore`. Choosing `null` forgets it. The phone's twin of `storedPreferenceListeners`.
export function storedChoice<T extends string | null>(key: string, parse: (stored: string | null) => T) {
    let current = parse(null)
    let loading: Promise<T> | null = null
    const listeners = new Set<() => void>()

    function publish(next: T) {
        current = next
        listeners.forEach(listener => listener())
    }

    function load(): Promise<T> {
        loading ??= SecureStore.getItemAsync(key)
            .then(stored => {
                publish(parse(stored))
                return current
            })
            .catch(() => current)
        return loading
    }

    function subscribe(listener: () => void) {
        listeners.add(listener)
        load()
        return () => {
            listeners.delete(listener)
        }
    }

    function choose(next: T) {
        loading = Promise.resolve(next)
        publish(next)
        bestEffort(next === null ? SecureStore.deleteItemAsync(key) : SecureStore.setItemAsync(key, next), `mobile.${key}.save`)
    }

    function useChoice(): [T, (next: T) => void] {
        return [useSyncExternalStore(subscribe, () => current), choose]
    }

    return { load, choose, useChoice }
}
