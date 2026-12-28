'use client'

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

import { storedPreferenceListeners } from '@/lib/stored-preference'

// The microphone the voice input records from: the chat, the Chief of Staff's dock, the answer to a
// question and Quick ask of the desktop app. None chosen is the system's default. Kept on this device;
// the storage event carries it to Quick ask's window, which shares this one's storage.
const STORAGE_KEY = 'rerun:microphone'

const { subscribe, notify } = storedPreferenceListeners(STORAGE_KEY)

export function readMicrophone(): string | null {
    try {
        return localStorage.getItem(STORAGE_KEY) || null
    } catch {
        return null
    }
}

export function setMicrophone(deviceId: string | null): void {
    try {
        if (deviceId) localStorage.setItem(STORAGE_KEY, deviceId)
        else localStorage.removeItem(STORAGE_KEY)
    } catch {
        return
    }
    notify()
}

export function useMicrophone(): string | null {
    return useSyncExternalStore(subscribe, readMicrophone, () => null)
}

export function microphoneAudio(deviceId: string | null): MediaTrackConstraints {
    return { echoCancellation: true, noiseSuppression: true, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) }
}

/** Thrown by `getUserMedia` when the chosen microphone is no longer there. */
export function isMissingMicrophone(err: unknown): boolean {
    const name = typeof err === 'object' && err !== null && 'name' in err ? err.name : null
    return name === 'OverconstrainedError' || name === 'NotFoundError'
}

export type Microphone = { deviceId: string; label: string }

// Chrome lists the system's default and the communications device again under these ids.
const ALIASES = new Set(['', 'default', 'communications'])

export function microphonesOf(devices: readonly MediaDeviceInfo[]): Microphone[] {
    return devices.filter(device => device.kind === 'audioinput' && !ALIASES.has(device.deviceId)).map(device => ({ deviceId: device.deviceId, label: device.label }))
}

async function listMicrophones(): Promise<Microphone[]> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return []
    try {
        return microphonesOf(await navigator.mediaDevices.enumerateDevices())
    } catch {
        return []
    }
}

/**
 * The microphones of this device, kept up to date as they are plugged in and out. Their names stay
 * empty until the microphone has been allowed once: `unlock` asks for it, then reads them again.
 */
export function useMicrophones() {
    const [microphones, setMicrophones] = useState<Microphone[]>([])

    const refresh = useCallback(async () => setMicrophones(await listMicrophones()), [])

    useEffect(() => {
        let live = true
        const read = () =>
            void listMicrophones().then(found => {
                if (live) setMicrophones(found)
            })
        read()
        const devices = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices
        devices?.addEventListener?.('devicechange', read)
        return () => {
            live = false
            devices?.removeEventListener?.('devicechange', read)
        }
    }, [])

    const labelled = microphones.some(microphone => microphone.label)

    const unlock = useCallback(async () => {
        if (labelled || !navigator.mediaDevices?.getUserMedia) return
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
            for (const track of stream.getTracks()) track.stop()
        } catch {
            return
        }
        await refresh()
    }, [labelled, refresh])

    return { microphones, unlock }
}
