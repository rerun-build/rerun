'use client'

import { useSyncExternalStore } from 'react'

const neverChanges = () => () => {}

// A value only the browser can read (the navigator, the window, the desktop shell), read without a
// hydration mismatch: the server and the hydrating render both see `serverValue`, the browser's own
// value comes right after. Read once: nothing tells React it changed later.
export function useClientValue<T>(readClient: () => T, serverValue: T): T {
    return useSyncExternalStore(neverChanges, readClient, () => serverValue)
}
