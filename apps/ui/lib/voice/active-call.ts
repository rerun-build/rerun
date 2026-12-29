'use client'

import { useSyncExternalStore } from 'react'

import type { WebCallSession } from './web-call'

// The call going on in the page, whichever coworker's panel placed it. `onScreen` says whether its bar
// is in sight; off screen, the shell shows it as a pill that brings it back or hangs it up.
export type HeldCall = {
    agentId: string
    name: string
    session: WebCallSession
    onScreen: boolean
    end: () => void
    reveal: () => void
}

let held: HeldCall | null = null
const listeners = new Set<() => void>()

function changed(): void {
    listeners.forEach(listener => listener())
}

export type CallClaim = {
    release: () => void
    update: (patch: Partial<Pick<HeldCall, 'onScreen' | 'name' | 'reveal'>>) => void
}

// One call at a time in the page: a new call hangs up the one before it.
export function claimCall(call: HeldCall): CallClaim {
    const previous = held
    held = call
    previous?.end()
    changed()
    let current = call
    return {
        release: () => {
            if (held !== current) return
            held = null
            changed()
        },
        update: patch => {
            if (held !== current) return
            current = { ...current, ...patch }
            held = current
            changed()
        },
    }
}

function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

export function useHeldCall(): HeldCall | null {
    return useSyncExternalStore(
        subscribe,
        () => held,
        () => null
    )
}

// A call is going on somewhere in the page: nothing else speaks meanwhile.
export function useCallHeld(): boolean {
    return useHeldCall() !== null
}
