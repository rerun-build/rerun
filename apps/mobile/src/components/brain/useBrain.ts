import type { BrainOverview } from '@rerun/contracts'

import { fetchBrain } from '@/api/brain'
import type { Caller } from '@/api/client'
import { useCaller } from '@/auth/useCaller'
import { loadHub, putHub, useHub } from '@/data/hub-store'

const brainKey = (caller: Caller, key: string) => `brain:${caller.workspaceId}:${key}`

// What the Brain screen and the screens it pushes read: one read for all of them, again after a write.
export function useBrain() {
    const caller = useCaller()
    return useHub<BrainOverview>(caller ? `brain:${caller.workspaceId}` : null, () => fetchBrain(caller!))
}

// A hub read keyed by what it reads: null until the caller is known.
export function useBrainRead<T>(key: string | null, read: (caller: Caller) => Promise<T>) {
    const caller = useCaller()
    return useHub<T>(caller && key ? brainKey(caller, key) : null, () => read(caller!))
}

// After a write, the reads it changed: read again now, whether a screen shows them or one opens later.
export function refreshBrain<T>(caller: Caller, key: string, read: (caller: Caller) => Promise<T>): Promise<T | null> {
    return loadHub(brainKey(caller, key), () => read(caller), undefined, { again: true }).catch(() => null)
}

// A write that answers with what it changed puts it where its read keeps it.
export function putBrain<T>(caller: Caller, key: string, value: T) {
    putHub(brainKey(caller, key), value)
}
