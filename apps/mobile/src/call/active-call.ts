import { useSyncExternalStore } from 'react'

import type { CallSession } from './session'

// Where a call is seen: the call screen of the phone, the car's screen. A call ends once neither shows it,
// or when one of them hangs up.
export type CallViewer = 'phone' | 'car'

type PlacedCall = { id: number; agentId: string; name: string; viewers: ReadonlySet<CallViewer> }

// The session of the placed call, once the app's call host has started it. `waitingOnPhone`: the
// coworker stopped on a card (an approval, a question) that only the phone answers.
export type LiveCall = { id: number; session: CallSession; waitingOnPhone: boolean }

export type Calls = { placed: PlacedCall | null; live: LiveCall | null }

// One call at a time on this phone, whichever screen started it, run by `CallHost` at the root of the app.
let calls: Calls = { placed: null, live: null }
let nextId = 1
const listeners = new Set<() => void>()

function change(next: Partial<Calls>): void {
    calls = { ...calls, ...next }
    listeners.forEach(listener => listener())
}

const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
}

export function useCalls(): Calls {
    return useSyncExternalStore(subscribe, () => calls)
}

export function readCalls(): Calls {
    return calls
}

// The call with this coworker, joined when it is already up, else placed instead of any other.
export function joinCall(viewer: CallViewer, agentId: string, name: string): number {
    const { placed } = calls
    if (placed?.agentId === agentId) {
        if (!placed.viewers.has(viewer)) change({ placed: { ...placed, viewers: new Set([...placed.viewers, viewer]) } })
        return placed.id
    }
    const id = nextId++
    change({ placed: { id, agentId, name, viewers: new Set([viewer]) }, live: null })
    return id
}

export function leaveCall(viewer: CallViewer): void {
    const { placed } = calls
    if (!placed?.viewers.has(viewer)) return
    const viewers = new Set(placed.viewers)
    viewers.delete(viewer)
    change(viewers.size > 0 ? { placed: { ...placed, viewers } } : { placed: null, live: null })
}

export function hangUpCall(): void {
    if (calls.placed) change({ placed: null, live: null })
}

export function publishCall(live: LiveCall): void {
    if (live.id === calls.placed?.id) change({ live })
}

export function unpublishCall(id: number): void {
    if (calls.live?.id === id) change({ live: null })
}
