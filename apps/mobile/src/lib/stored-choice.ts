import { bestEffort, reportBestEffortFailure } from '@rerun/contracts'
import * as SecureStore from 'expo-secure-store'

import { moduleStore } from '@/lib/module-store'

// A choice kept on the phone under one key, read once per launch on its first use, shared
// by every screen that shows it. Choosing `null` forgets it. The phone's twin of `storedPreferenceListeners`.
export function storedChoice<T extends string | null>(key: string, parse: (stored: string | null) => T) {
    const store = moduleStore<T>(() => parse(null), load)
    let loading: Promise<T> | null = null

    function load(): Promise<T> {
        loading ??= SecureStore.getItemAsync(key)
            .then(stored => {
                store.set(parse(stored))
                return store.get()
            })
            .catch(error => {
                reportBestEffortFailure(error, `mobile.${key}.read`)
                return store.get()
            })
        return loading
    }

    function choose(next: T) {
        loading = Promise.resolve(next)
        store.set(next)
        bestEffort(next === null ? SecureStore.deleteItemAsync(key) : SecureStore.setItemAsync(key, next), `mobile.${key}.save`)
    }

    function useChoice(): [T, (next: T) => void] {
        return [store.useValue(), choose]
    }

    return { load, choose, useChoice }
}
