'use client'

import { loadModelPinsAction, toggleModelPinAction } from '@/app/api/_actions/workspace-connection.actions'
import { useErrorText } from '@/hooks/useErrorText'
import { sameModelChoice, withModelPin, type ModelChoice } from '@rerun/contracts'
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { toast } from 'sonner'

// The models the person signed in keeps at the top of every model picker of the workspace, saved on
// their membership so the web and the mobile app read the same list. One read per session, shared by
// every mounted picker; a toggle shows at once and goes back if the hub refuses it.

const EMPTY: ModelChoice[] = []
let pins: ModelChoice[] = EMPTY
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

function setPins(next: ModelChoice[]) {
    pins = next
    for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

function load() {
    loading ??= loadModelPinsAction().then(
        loaded => {
            if (loaded) setPins(loaded)
            else loading = null
        },
        () => {
            loading = null
        }
    )
}

// Toggles go out one after the other, so the last click is the list the hub keeps.
let writes: Promise<unknown> = Promise.resolve()

export function usePinnedModels() {
    const current = useSyncExternalStore(subscribe, () => pins, () => EMPTY)
    const errorText = useErrorText()
    useEffect(load, [])

    const isPinned = useCallback((connectionId: string, model: string) => current.some(pin => sameModelChoice(pin, { connectionId, model })), [current])
    const togglePin = useCallback(
        (connectionId: string, model: string) => {
            const input = { connectionId, model, pinned: !pins.some(pin => sameModelChoice(pin, { connectionId, model })) }
            const before = pins
            setPins(withModelPin(pins, input))
            writes = writes.then(async () => {
                const result = await toggleModelPinAction(input).catch(() => ({ success: false as const, error: null }))
                if (result.success) return setPins(result.pins)
                setPins(before)
                toast.error(errorText(result))
            })
        },
        [errorText]
    )
    return { pins: current, isPinned, togglePin }
}
