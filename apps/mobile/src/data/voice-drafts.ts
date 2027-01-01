import type { KeptVoice } from '@rerun/contracts'
import { Directory, File, Paths } from 'expo-file-system'

/** A voice message kept on the phone until it has really left: the only copy of what was said. */
export type KeptRecording = KeptVoice & {
    id: string
    userId: string
    workspaceId: number
    /** The coworker's conversation it was spoken in, or its new one that has no session yet. */
    conversation: string
    createdAt: number
}

export type KeptRecordings = { kept: readonly KeptRecording[]; sending: ReadonlySet<string> }

// Documents, not the cache: the system empties the cache when short of space, and nothing else holds the audio.
const folder = () => new Directory(Paths.document, 'voice-drafts')
const audioOf = (id: string) => new File(folder(), `${id}.m4a`)
const listFile = () => new File(folder(), 'kept.json')

let snapshot: KeptRecordings | null = null
// A recording the phone had no room to keep still plays and leaves from where the recorder wrote it.
const leftInCache = new Map<string, string>()
const listeners = new Set<() => void>()

function readList(): KeptRecording[] {
    try {
        const file = listFile()
        return file.exists ? (JSON.parse(file.textSync()) as KeptRecording[]) : []
    } catch (error) {
        console.warn('[voice] kept recordings not read', error)
        return []
    }
}

function show(next: Partial<KeptRecordings>) {
    snapshot = { ...keptRecordings(), ...next }
    if (next.kept) {
        try {
            folder().create({ intermediates: true, idempotent: true })
            listFile().writeSync(JSON.stringify(next.kept))
        } catch (error) {
            console.warn('[voice] kept recordings not written', error)
        }
    }
    listeners.forEach(listener => listener())
}

export function keptRecordings(): KeptRecordings {
    snapshot ??= { kept: readList(), sending: new Set() }
    return snapshot
}

export function subscribeKeptRecordings(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
}

export const keptRecording = (id: string) => keptRecordings().kept.find(recording => recording.id === id)

// Built at each read: iOS moves the app's folder at every update, so only the name of the file is kept.
export const keptAudioUri = (id: string) => leftInCache.get(id) ?? audioOf(id).uri

export function keepRecording(recording: KeptRecording, recordedAt: string) {
    try {
        folder().create({ intermediates: true, idempotent: true })
        new File(recordedAt).moveSync(audioOf(recording.id))
    } catch (error) {
        console.warn('[voice] recording left in the cache', error)
        leftInCache.set(recording.id, recordedAt)
    }
    show({ kept: [...keptRecordings().kept, recording] })
}

export function updateKeptRecording(id: string, change: Partial<KeptRecording>) {
    show({ kept: keptRecordings().kept.map(recording => (recording.id === id ? { ...recording, ...change } : recording)) })
}

export function dropKeptRecordings(gone: (recording: KeptRecording) => boolean) {
    const { kept, sending } = keptRecordings()
    const dropped = kept.filter(gone)
    if (dropped.length === 0) return
    for (const { id } of dropped) {
        leftInCache.delete(id)
        try {
            const audio = audioOf(id)
            if (audio.exists) audio.delete()
        } catch (error) {
            console.warn('[voice] recording not deleted', error)
        }
    }
    show({ kept: kept.filter(recording => !dropped.includes(recording)), sending: new Set([...sending].filter(id => !dropped.some(recording => recording.id === id))) })
}

export function markSending(id: string, sending: boolean) {
    const current = keptRecordings().sending
    if (current.has(id) === sending) return
    const next = new Set(current)
    if (sending) next.add(id)
    else next.delete(id)
    show({ sending: next })
}
