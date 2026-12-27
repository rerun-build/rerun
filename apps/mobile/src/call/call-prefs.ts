import { File, Paths } from 'expo-file-system'
import { useSyncExternalStore } from 'react'

// What the caller chose for their calls, on this phone: the voice of each language, the captions, and
// the coworkers last called from the car, the latest first.
export type CallPrefs = { voices: Record<string, string>; captions: boolean; carRecents: string[] }

const DEFAULTS: CallPrefs = { voices: {}, captions: true, carRecents: [] }
const CAR_RECENTS_KEPT = 3
const prefsFile = () => new File(Paths.document, 'call-prefs.json')
const listeners = new Set<() => void>()
let current: CallPrefs | null = null

function read(): CallPrefs {
    if (current) return current
    try {
        const file = prefsFile()
        const stored = file.exists ? (JSON.parse(file.textSync()) as Partial<CallPrefs>) : {}
        const carRecents = Array.isArray(stored.carRecents) ? stored.carRecents.filter(id => typeof id === 'string') : []
        current = { voices: typeof stored.voices === 'object' && stored.voices ? stored.voices : {}, captions: stored.captions !== false, carRecents }
    } catch {
        current = DEFAULTS
    }
    return current
}

export function readCallPrefs(): CallPrefs {
    return read()
}

export function changeCallPrefs(change: (prefs: CallPrefs) => CallPrefs): void {
    current = change(read())
    try {
        prefsFile().write(JSON.stringify(current))
    } catch {
        // Kept for this session of the app only: the next one starts from the defaults again.
    }
    listeners.forEach(listener => listener())
}

export function useCallPrefs(): CallPrefs {
    return useSyncExternalStore(
        listener => {
            listeners.add(listener)
            return () => listeners.delete(listener)
        },
        read,
    )
}

export function rememberCarCall(agentId: string): void {
    changeCallPrefs(prefs => ({ ...prefs, carRecents: [agentId, ...prefs.carRecents.filter(id => id !== agentId)].slice(0, CAR_RECENTS_KEPT) }))
}
