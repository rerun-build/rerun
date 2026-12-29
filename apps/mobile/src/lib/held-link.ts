import { moduleStore } from '@/lib/module-store'

// A link the router must not open as a screen: it waits here, under an id of its own, until the screen
// that acts on it takes it, then forgets that id. A newer link replaces the one still waiting.
export function heldLinks<T extends object>(prefix: string) {
    const pending = moduleStore<(T & { id: string }) | null>(() => null)
    let held = 0

    return {
        hold(link: T) {
            pending.set({ id: `${prefix}-${++held}`, ...link })
        },
        forget(id: string) {
            if (pending.get()?.id === id) pending.set(null)
        },
        usePending: pending.useValue,
    }
}
