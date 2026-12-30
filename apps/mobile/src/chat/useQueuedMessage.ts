import { enqueueQueued, moveQueued, parseQueue, promoteQueued, rebindQueue, rewriteQueued, type QueuedMessage } from '@rerun/contracts'
import { randomUUID } from 'expo-crypto'
import { Directory, File, Paths } from 'expo-file-system'
import { useCallback, useEffect, useRef, useState } from 'react'

// A file per conversation, not SecureStore: a value there is capped at 2 KB and a message is not.
const folder = () => new Directory(Paths.document, 'queued-messages')
const fileOf = (key: string) => new File(folder(), `${key.replace(/[^\w-]/g, '_')}.json`)

function read(key: string): QueuedMessage[] {
    try {
        const file = fileOf(key)
        return file.exists ? parseQueue(file.textSync()) : []
    } catch {
        return []
    }
}

function write(key: string, queue: QueuedMessage[]) {
    try {
        const file = fileOf(key)
        if (queue.length === 0) {
            if (file.exists) file.delete()
            return
        }
        folder().create({ intermediates: true, idempotent: true })
        // Every change reads the file again: `write` fills it later, and a message sent came back or the next one was lost.
        file.writeSync(JSON.stringify(queue))
    } catch {}
}

// `restoredIds` names what was already waiting when the conversation opened, as opposed to what the
// person just queued: only the former has to prove the run it was queued behind is still the one
// running.
// `leavingId` is the message on its way: it stays in the file until the hub names the run it started,
// so a send refused, cut by the app leaving the screen or by the network leaves it first in line (RER-1768).
type QueueState = { queue: QueuedMessage[]; restoredIds: string[]; leavingId: string | null }

const restoredFrom = (queue: QueuedMessage[]): QueueState => ({ queue, restoredIds: queue.map(item => item.id), leavingId: null })

/**
 * The web's `useQueuedMessage`: the messages waiting behind the run in flight, in the order they
 * leave, kept on the phone so they survive the app being closed while the run keeps going.
 */
export function useQueuedMessage(key: string) {
    const [{ queue, restoredIds, leavingId }, setState] = useState<QueueState>(() => restoredFrom(read(key)))
    const leavingRef = useRef<string | null>(null)
    const [editing, setEditing] = useState<string | null>(null)
    const markLeaving = useCallback((id: string | null) => {
        leavingRef.current = id
        setState(prev => ({ ...prev, leavingId: id }))
    }, [])

    useEffect(() => {
        leavingRef.current = null
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the edit is left and the stored queue read as the conversation changes
        setEditing(null)
        setState(restoredFrom(read(key)))
    }, [key])

    const update = useCallback(
        (change: (queue: QueuedMessage[]) => QueuedMessage[]) => {
            const next = change(read(key))
            write(key, next)
            setState(prev => ({ ...prev, queue: next }))
        },
        [key]
    )

    const enqueue = useCallback(
        (text: string, behindRunId: string | null) => {
            const item: QueuedMessage = { id: randomUUID(), text, createdAt: Date.now(), behindRunId }
            update(queue => enqueueQueued(queue, item))
        },
        [update]
    )

    const remove = useCallback((id: string) => update(queue => queue.filter(item => item.id !== id)), [update])

    const leave = useCallback((id: string) => markLeaving(id), [markLeaving])

    // The hub started the run of the message on its way: it has left for good.
    const accepted = useCallback(() => {
        const id = leavingRef.current
        if (!id) return
        markLeaving(null)
        remove(id)
    }, [markLeaving, remove])

    // The send ended without a run: the message never left the line.
    const stayed = useCallback(() => markLeaving(null), [markLeaving])

    const promote = useCallback((id: string) => update(queue => promoteQueued(queue, id)), [update])

    const move = useCallback((id: string, toId: string) => update(queue => moveQueued(queue, id, toId)), [update])

    const startEdit = useCallback((id: string) => setEditing(id), [])

    const cancelEdit = useCallback(() => setEditing(null), [])

    const saveEdit = useCallback(
        (id: string, text: string) => {
            update(queue => rewriteQueued(queue, id, text))
            setEditing(null)
        },
        [update]
    )

    const rebind = useCallback((behindRunId: string) => update(queue => rebindQueue(queue, behindRunId)), [update])

    // The message on its way is not on the strip any more: clearing what waits leaves it to its send.
    const clear = useCallback(() => update(queue => queue.filter(item => item.id === leavingRef.current)), [update])

    // A message removed or sent since is not being rewritten any more.
    const editingId = queue.some(item => item.id === editing && item.id !== leavingId) ? editing : null

    return { queue, restoredIds, leavingId, editingId, startEdit, cancelEdit, saveEdit, enqueue, remove, leave, accepted, stayed, promote, move, rebind, clear }
}
