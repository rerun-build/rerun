import { moduleStore } from '@/lib/module-store'

import type { CallSession } from './session'

// Where a call is seen: the call screen of the phone, the car's screen. A call ends once neither shows it,
// or when one of them hangs up.
export type CallViewer = 'phone' | 'car'

// `sessionId`: the conversation the call goes on in, null for one of its own that its pick-up opens.
type PlacedCall = { id: number; agentId: string; name: string; sessionId: string | null; viewers: ReadonlySet<CallViewer> }

// The session of the placed call, once the app's call host has started it. `waitingOnPhone`: the
// coworker stopped on a card (an approval, a question) that only the phone answers.
export type LiveCall = { id: number; session: CallSession; waitingOnPhone: boolean }

export type Calls = { placed: PlacedCall | null; live: LiveCall | null }

// One call at a time on this phone, whichever screen started it, run by `CallHost` at the root of the app.
const calls = moduleStore<Calls>(() => ({ placed: null, live: null }))
let nextId = 1

function change(next: Partial<Calls>): void {
    calls.set({ ...calls.get(), ...next })
}

export const useCalls = calls.useValue

export const readCalls = calls.get

// Placed instead of any other call, one with the same coworker included.
export function placeCall(viewer: CallViewer, { agentId, name, sessionId }: Pick<PlacedCall, 'agentId' | 'name' | 'sessionId'>): number {
    const id = nextId++
    change({ placed: { id, agentId, name, sessionId, viewers: new Set([viewer]) }, live: null })
    return id
}

// The call with this coworker, whatever its conversation, joined when it is already up, else placed in a new one.
export function joinCall(viewer: CallViewer, agentId: string, name: string): number {
    const { placed } = calls.get()
    if (placed?.agentId === agentId) {
        if (!placed.viewers.has(viewer)) change({ placed: { ...placed, viewers: new Set([...placed.viewers, viewer]) } })
        return placed.id
    }
    return placeCall(viewer, { agentId, name, sessionId: null })
}

export function leaveCall(viewer: CallViewer): void {
    const { placed } = calls.get()
    if (!placed?.viewers.has(viewer)) return
    const viewers = new Set(placed.viewers)
    viewers.delete(viewer)
    change(viewers.size > 0 ? { placed: { ...placed, viewers } } : { placed: null, live: null })
}

export function hangUpCall(): void {
    if (calls.get().placed) change({ placed: null, live: null })
}

export function publishCall(live: LiveCall): void {
    if (live.id === calls.get().placed?.id) change({ live })
}

export function unpublishCall(id: number): void {
    if (calls.get().live?.id === id) change({ live: null })
}
