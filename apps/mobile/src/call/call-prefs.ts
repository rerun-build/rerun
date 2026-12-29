import { File, Paths } from 'expo-file-system'

import { moduleStore } from '@/lib/module-store'

// What the caller chose for their calls, on this phone: the voice of each language, the captions, and
// the coworkers last called from the car, the latest first.
export type CallPrefs = { voices: Record<string, string>; captions: boolean; carRecents: string[] }

const DEFAULTS: CallPrefs = { voices: {}, captions: true, carRecents: [] }
const CAR_RECENTS_KEPT = 3
const prefsFile = () => new File(Paths.document, 'call-prefs.json')

function read(): CallPrefs {
    try {
        const file = prefsFile()
        const stored = file.exists ? (JSON.parse(file.textSync()) as Partial<CallPrefs>) : {}
        const carRecents = Array.isArray(stored.carRecents) ? stored.carRecents.filter(id => typeof id === 'string') : []
        return { voices: typeof stored.voices === 'object' && stored.voices ? stored.voices : {}, captions: stored.captions !== false, carRecents }
    } catch {
        return DEFAULTS
    }
}

const store = moduleStore(read)

export const readCallPrefs = store.get

export function changeCallPrefs(change: (prefs: CallPrefs) => CallPrefs): void {
    const next = change(store.get())
    try {
        prefsFile().write(JSON.stringify(next))
    } catch {
        // Kept for this session of the app only: the next one starts from the defaults again.
    }
    store.set(next)
}

export const useCallPrefs = store.useValue

export function rememberCarCall(agentId: string): void {
    changeCallPrefs(prefs => ({ ...prefs, carRecents: [agentId, ...prefs.carRecents.filter(id => id !== agentId)].slice(0, CAR_RECENTS_KEPT) }))
}
