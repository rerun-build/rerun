import { useSyncExternalStore } from 'react'

function subscribe(onChange: () => void) {
    window.addEventListener('online', onChange)
    window.addEventListener('offline', onChange)
    return () => {
        window.removeEventListener('online', onChange)
        window.removeEventListener('offline', onChange)
    }
}

/** False once the browser knows it has no network. True says less: the network may still lead nowhere. */
export const useOnline = () =>
    useSyncExternalStore(
        subscribe,
        () => navigator.onLine,
        () => true
    )
