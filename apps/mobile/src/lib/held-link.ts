import { useSyncExternalStore } from 'react'

// A link the router must not open as a screen: it waits here, under an id of its own, until the screen
// that acts on it takes it, then forgets that id. A newer link replaces the one still waiting.
export function heldLinks<T extends object>(prefix: string) {
    let pending: (T & { id: string }) | null = null
    let held = 0
    const listeners = new Set<() => void>()

    function publish(next: (T & { id: string }) | null) {
        pending = next
        listeners.forEach(listener => listener())
    }

    function subscribe(listener: () => void) {
        listeners.add(listener)
        return () => {
            listeners.delete(listener)
        }
    }

    return {
        hold(link: T) {
            publish({ id: `${prefix}-${++held}`, ...link })
        },
        forget(id: string) {
            if (pending?.id === id) publish(null)
        },
        usePending(): (T & { id: string }) | null {
            return useSyncExternalStore(subscribe, () => pending)
        },
    }
}
