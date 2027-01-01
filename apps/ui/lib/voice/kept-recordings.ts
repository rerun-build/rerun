import { decodePeaks, encodePeaks, reportBestEffortFailure, type KeptVoice } from '@rerun/contracts'
import { nanoid } from 'nanoid'

import type { VoiceRecording } from '@/hooks/useVoiceRecorder'
import type { RecordingFormat } from '@/lib/voice/recording'

/** A voice message kept on this device until it has really left: the only copy of what was said. */
export type KeptRecording = KeptVoice & {
    id: string
    userId: string
    workspaceId: number
    /** The conversation it was spoken in: its session, or the tab of one that has none yet. */
    conversation: string
    /** Said first in a "New conversation" the hub knows nothing of: only this device can lead back to it. */
    unwritten?: boolean
    createdAt: number
    blob: Blob
    format: RecordingFormat
}

export type KeptRecordings = {
    kept: readonly KeptRecording[]
    sending: ReadonlySet<string>
    /** Their message is on screen in its conversation: nowhere else offers to send them. */
    inThread: ReadonlySet<string>
    /** What an earlier page kept is known. */
    read: boolean
}

const DATABASE = 'rerun-voice'
const STORE = 'kept'
const NOTHING_KEPT: KeptRecordings = { kept: [], sending: new Set(), inThread: new Set(), read: false }

// The list is read from memory, so a browser that refuses IndexedDB (a private window, a full disk) still
// keeps the recordings for as long as the page lives.
let snapshot = NOTHING_KEPT
let loading: Promise<void> | null = null
// What this page knows better than the store: a write under way, or one the browser refused.
const unsaved = new Set<string>()
const audioUrls = new Map<string, string>()
const listeners = new Set<() => void>()
const otherTabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(DATABASE)

function openDatabase(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DATABASE, 1)
        request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
    })
}

async function inStore<T>(mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const database = await openDatabase()
    try {
        return await new Promise<T>((resolve, reject) => {
            const transaction = database.transaction(STORE, mode)
            const request = ask(transaction.objectStore(STORE))
            transaction.oncomplete = () => resolve(request.result)
            transaction.onerror = () => reject(transaction.error)
            transaction.onabort = () => reject(transaction.error)
        })
    } finally {
        database.close()
    }
}

function show(next: Partial<KeptRecordings>) {
    snapshot = { ...snapshot, ...next }
    listeners.forEach(listener => listener())
}

async function readStore() {
    try {
        const stored = await inStore<KeptRecording[]>('readonly', store => store.getAll())
        const ahead = snapshot.kept.filter(recording => unsaved.has(recording.id))
        show({ read: true, kept: [...stored.filter(recording => !unsaved.has(recording.id)), ...ahead].sort((a, b) => a.createdAt - b.createdAt) })
    } catch (error) {
        reportBestEffortFailure(error, 'kept voice recordings not read')
        show({ read: true })
    }
}

const load = () => (loading ??= readStore())

// One write after the other, each with what is known by then: the path and the words of a recording land
// moments apart, and neither may put back what the other or a discard has just changed.
let writes = Promise.resolve()
function inTurn(write: () => Promise<void>) {
    writes = writes.then(write).then(
        () => otherTabs?.postMessage(null),
        error => reportBestEffortFailure(error, 'kept voice recordings not written')
    )
    return writes
}

const save = (id: string) =>
    inTurn(async () => {
        const recording = keptRecording(id)
        if (!recording) return
        await inStore('readwrite', store => store.put(recording))
        if (keptRecording(id) === recording) unsaved.delete(id)
    })

otherTabs?.addEventListener('message', () => {
    if (loading) loading = loading.then(readStore)
})

export function subscribeKeptRecordings(listener: () => void) {
    listeners.add(listener)
    void load()
    return () => void listeners.delete(listener)
}

export const keptRecordings = () => snapshot
export const noKeptRecordings = () => NOTHING_KEPT

export const keptRecording = (id: string) => snapshot.kept.find(recording => recording.id === id)

type KeptFor = Pick<KeptRecording, 'userId' | 'workspaceId' | 'conversation' | 'keepsAudio' | 'quote' | 'unwritten'>

export function recordingToKeep({ blob, durationMs, format, levels }: VoiceRecording, owner: KeptFor): KeptRecording {
    return { ...owner, id: `${Date.now().toString(36)}-${nanoid(6)}`, createdAt: Date.now(), blob, durationMs, format, peaks: decodePeaks(encodePeaks(levels)), attachments: [] }
}

export async function keepRecording(recording: KeptRecording) {
    unsaved.add(recording.id)
    show({ kept: [...snapshot.kept, recording] })
    await load()
    await save(recording.id)
}

/** What is learned of a recording on its way out. One thrown away in the meantime stays gone. */
export async function updateKeptRecording(id: string, change: Partial<KeptRecording>) {
    const recording = keptRecording(id)
    if (!recording) return
    const next = { ...recording, ...change }
    unsaved.add(id)
    show({ kept: snapshot.kept.map(item => (item.id === id ? next : item)) })
    await save(id)
}

export async function dropKeptRecordings(gone: (recording: KeptRecording) => boolean) {
    await load()
    const dropped = snapshot.kept.filter(gone)
    if (dropped.length === 0) return
    show({
        kept: snapshot.kept.filter(recording => !dropped.includes(recording)),
        sending: new Set([...snapshot.sending].filter(id => !dropped.some(recording => recording.id === id))),
    })
    for (const { id } of dropped) {
        unsaved.delete(id)
        URL.revokeObjectURL(audioUrls.get(id) ?? '')
        audioUrls.delete(id)
        await inTurn(() => inStore('readwrite', store => store.delete(id)))
    }
}

/** Where the page plays it from, until it is dropped. */
export function keptAudioUrl({ id, blob }: KeptRecording): string {
    const known = audioUrls.get(id)
    if (known) return known
    const url = URL.createObjectURL(blob)
    audioUrls.set(id, url)
    return url
}

function mark(list: 'sending' | 'inThread', id: string, marked: boolean) {
    if (snapshot[list].has(id) === marked) return
    const next = new Set(snapshot[list])
    if (marked) next.add(id)
    else next.delete(id)
    show({ [list]: next })
}

export const markSending = (id: string, isSending: boolean) => mark('sending', id, isSending)
export const markInThread = (id: string, isInThread: boolean) => mark('inThread', id, isInThread)

/** One tab at a time sends a recording: nothing happens here while another one does. */
export async function whileOnlySender(id: string, send: () => Promise<void>): Promise<void> {
    if (!navigator.locks) return send()
    await navigator.locks.request(`${DATABASE}:${id}`, { ifAvailable: true }, async lock => {
        if (lock) await send()
    })
}
