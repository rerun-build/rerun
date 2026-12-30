'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { nanoid } from 'nanoid'
import { enqueueQueued, moveQueued, parseQueue, promoteQueued, rebindQueue, rewriteQueued, type QueuedMessage } from '@rerun/contracts'
import { setLocalValue } from '@/lib/local-flag'

function getStorageKey(uid: string) {
    return `composer-queued-${uid}`
}

// Which tab lets the queue go: every tab on the conversation sees the run end, and a second one
// sending the next message would land it in the run the first one just started. The hold outlasts the
// hub's ~26 s of retries on a queued send, during which the message stays stored (RER-1768).
const TAB_ID = nanoid(8)
const FLUSH_HOLD_MS = 30_000

// The message a tab is rewriting, which no other tab may send. Said again while the edit lasts, for a tab
// that died without letting go; a browser slows the timers of a hidden tab to one a minute.
const EDIT_HOLD_MS = 90_000
const EDIT_BEAT_MS = 20_000
const EDIT_RETRY_MS = 5_000

const editingKeyOf = (uid: string) => `${getStorageKey(uid)}:editing`

function readEditing(uid: string): { tab?: string; id?: string; at?: number } | null {
    try {
        return JSON.parse(localStorage.getItem(editingKeyOf(uid)) ?? 'null')
    } catch {
        return null
    }
}

function holdForEdit(uid: string, id: string) {
    setLocalValue(editingKeyOf(uid), JSON.stringify({ tab: TAB_ID, id, at: Date.now() }))
}

function releaseEdit(uid: string) {
    if (readEditing(uid)?.tab === TAB_ID) localStorage.removeItem(editingKeyOf(uid))
}

/** The waiting message another tab is rewriting, and how long, in ms, that tab still holds it. */
function editElsewhere(uid: string): { first: boolean; heldFor: number } | null {
    const held = readEditing(uid)
    if (!held || held.tab === TAB_ID || typeof held.at !== 'number') return null
    const place = read(uid).findIndex(item => item.id === held.id)
    const heldFor = EDIT_HOLD_MS - (Date.now() - held.at)
    return place === -1 || heldFor <= 0 ? null : { first: place === 0, heldFor }
}

function read(uid: string): QueuedMessage[] {
    try {
        return parseQueue(localStorage.getItem(getStorageKey(uid)))
    } catch {
        return []
    }
}

function write(uid: string, queue: QueuedMessage[]) {
    try {
        if (queue.length === 0) localStorage.removeItem(getStorageKey(uid))
        else localStorage.setItem(getStorageKey(uid), JSON.stringify(queue))
    } catch {}
}

// `restoredIds` names what was already waiting when the chat opened, as opposed to what the user
// just queued: only the former has to prove the run it was queued behind is still the one running.
// `uid` is the queue the state was read from: a chat that moves to another conversation renders once
// before its queue is read, and that render must not hand it the messages of the one it left (RER-654).
// `leavingId` is the message this tab is sending: it stays stored until the hub names the run it
// started, so a send refused, cut by a reload or by the network leaves it first in line (RER-1768).
type QueueState = { uid: string | null; queue: QueuedMessage[]; restoredIds: string[]; leavingId: string | null }

const NOTHING_QUEUED: QueueState = { uid: null, queue: [], restoredIds: [], leavingId: null }

/**
 * The messages waiting behind the run in flight, in the order they leave. Stored next to the
 * composer draft (see useComposerDraft) so they survive a reload while the run keeps going, and so a
 * second tab on the same conversation follows every message this one adds, sends or discards.
 */
export function useQueuedMessage(uid: string) {
    const [state, setState] = useState<QueueState>(NOTHING_QUEUED)
    const leavingRef = useRef<string | null>(null)
    // The message being rewritten, and its words so far: kept here, as the composer that shows the field
    // gives its place to a question the coworker asks meanwhile.
    const [editing, setEditing] = useState<string | null>(null)
    const editDraftRef = useRef<string | null>(null)

    useEffect(() => {
        const found = read(uid)
        leavingRef.current = null
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the edit is left and the stored queue read as the conversation changes
        setEditing(null)
        setState({ uid, queue: found, restoredIds: found.map(item => item.id), leavingId: null })
    }, [uid])

    // The storage event only fires in the other tabs, which is exactly who needs telling.
    useEffect(() => {
        const key = getStorageKey(uid)
        const onStorage = (event: StorageEvent) => {
            if (event.key !== null && event.key !== key) return
            setState(prev => (prev.uid === uid ? { ...prev, queue: read(uid) } : prev))
        }
        window.addEventListener('storage', onStorage)
        return () => window.removeEventListener('storage', onStorage)
    }, [uid])

    // Every change starts from what is stored rather than from this tab's copy: another tab may have
    // queued a message since, and writing this copy back would drop it.
    const update = useCallback(
        (change: (queue: QueuedMessage[]) => QueuedMessage[]) => {
            const next = change(read(uid))
            write(uid, next)
            setState(prev => (prev.uid === uid ? { ...prev, queue: next } : { uid, queue: next, restoredIds: [], leavingId: null }))
        },
        [uid]
    )

    // `front` puts the message first in line: one ⌘↵ sends now, or one the Chief of Staff was refused.
    const enqueue = useCallback(
        (text: string, behindRunId: string | null, options?: { front?: boolean }) => {
            const item: QueuedMessage = { id: nanoid(8), text, createdAt: Date.now(), behindRunId }
            update(queue => enqueueQueued(queue, item, options?.front))
        },
        [update]
    )

    const remove = useCallback((id: string) => update(queue => queue.filter(item => item.id !== id)), [update])

    const markLeaving = useCallback(
        (id: string | null) => {
            leavingRef.current = id
            setState(prev => (prev.uid === uid ? { ...prev, leavingId: id } : prev))
        },
        [uid]
    )

    const leave = useCallback((id: string) => markLeaving(id), [markLeaving])

    // The hub started the run of the message on its way: it has left for good. A run started by another
    // text (a message typed meanwhile) leaves it waiting.
    const accepted = useCallback(
        (sentText: string) => {
            const id = leavingRef.current
            if (!id) return
            const leaving = read(uid).find(item => item.id === id)
            if (leaving && leaving.text !== sentText) return
            markLeaving(null)
            remove(id)
        },
        [uid, markLeaving, remove]
    )

    // The send ended without a run: the message never left the line.
    const stayed = useCallback(() => markLeaving(null), [markLeaving])

    const promote = useCallback((id: string) => update(queue => promoteQueued(queue, id)), [update])

    const move = useCallback((id: string, toId: string) => update(queue => moveQueued(queue, id, toId)), [update])

    const startEdit = useCallback((id: string) => {
        editDraftRef.current = null
        setEditing(id)
    }, [])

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

    // 0 when this tab may send the next message, and takes the hand: no other tab has sent one for
    // this conversation in the last few seconds. Otherwise how long, in ms, until it may ask again:
    // the tab holding the hand may have been closed or reloaded since, and nobody would let go.
    const claimFlush = useCallback((): number => {
        const edited = editElsewhere(uid)
        if (edited?.first) return Math.min(edited.heldFor, EDIT_RETRY_MS)
        const key = `${getStorageKey(uid)}:flushing`
        try {
            const held = JSON.parse(localStorage.getItem(key) ?? 'null') as { tab?: string; at?: number } | null
            const heldFor = held && held.tab !== TAB_ID && typeof held.at === 'number' ? Date.now() - held.at : FLUSH_HOLD_MS
            if (heldFor < FLUSH_HOLD_MS) return FLUSH_HOLD_MS - heldFor
            localStorage.setItem(key, JSON.stringify({ tab: TAB_ID, at: Date.now() }))
        } catch {}
        return 0
    }, [uid])

    // Someone is at work on this queue in another tab: found waiting at load, it was not left behind.
    const isEditedElsewhere = useCallback(() => editElsewhere(uid) !== null, [uid])

    const { queue, restoredIds, leavingId } = state.uid === uid ? state : NOTHING_QUEUED
    // A message removed or sent since, from here or from another tab, is not being rewritten any more.
    const editingId = queue.some(item => item.id === editing && item.id !== leavingId) ? editing : null
    useEffect(() => {
        if (editingId === null) return
        const hold = () => holdForEdit(uid, editingId)
        const release = () => releaseEdit(uid)
        hold()
        const beat = setInterval(hold, EDIT_BEAT_MS)
        window.addEventListener('pagehide', release)
        return () => {
            clearInterval(beat)
            window.removeEventListener('pagehide', release)
            release()
        }
    }, [uid, editingId])

    return { queue, restoredIds, leavingId, editingId, editDraftRef, startEdit, cancelEdit, saveEdit, enqueue, remove, leave, accepted, stayed, promote, move, rebind, clear, claimFlush, isEditedElsewhere }
}
