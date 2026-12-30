import { mergeQueued, queuedPreview, shouldFlush, shouldKeepQueue, type SessionStatus } from '@rerun/contracts'
import { useEffect, useRef, useState, type RefObject } from 'react'

import type { useCoworkerChat } from './useCoworkerChat'
import type { useQueuedMessage } from './useQueuedMessage'

type QueueFlushOptions = {
    queue: ReturnType<typeof useQueuedMessage>
    chat: Pick<ReturnType<typeof useCoworkerChat>, 'fresh' | 'busy' | 'status' | 'error' | 'activeRunId' | 'send' | 'clearError'>
    // What the hub says the conversation is doing.
    status: SessionStatus | null
    draft: string
    setDraft: (draft: string) => void
    uploading: boolean
    // Set while a message of the queue is on its way: the engine refusing it puts it back first in line.
    queuedSendRef: RefObject<boolean>
    // Called as a queued message leaves, to follow it down the thread.
    onFlush: () => void
    // Stops the run in flight; false when the hub could not.
    stopRun: () => Promise<unknown>
}

/**
 * The web's queue leaving: what waits behind a run is sent one message per run once it ends. A queue
 * found waiting when the conversation opened only keeps waiting while a run still holds it; otherwise
 * it goes back to the composer as one draft rather than leaving days later on its own. Judged once,
 * before anything of it may leave. A draft already written keeps the queue on screen, for the person
 * to decide. A message being rewritten holds itself and what waits behind it.
 */
export function useQueueFlush({ queue, chat, status, draft, setDraft, uploading, queuedSendRef, onFlush, stopRun }: QueueFlushOptions) {
    const queued = queue.queue[0] ?? null
    const [stopping, setStopping] = useState(false)
    const restoredKey = queue.restoredIds.join(' ')
    const restoredQueue = queue.queue.some(item => queue.restoredIds.includes(item.id))
    const restoredJudged = useRef<{ key: string; kept: boolean } | null>(null)
    useEffect(() => {
        if (queue.editingId || !restoredQueue || restoredJudged.current?.key === restoredKey || !chat.fresh || chat.busy || status === 'working') return
        if (shouldKeepQueue(queue.queue, chat.activeRunId())) {
            restoredJudged.current = { key: restoredKey, kept: true }
            return
        }
        if (draft.trim()) return
        restoredJudged.current = { key: restoredKey, kept: false }
        setDraft(queuedPreview(mergeQueued(queue.queue)).text)
        queue.clear()
    }, [restoredQueue, restoredKey, draft, chat, status, queue, setDraft])

    const canFlush = shouldFlush({ queued, busy: chat.busy || stopping, uploading, status: chat.status, hasError: !!chat.error })
    // The message this render already handed over: until the send has turned the status, the next
    // one in line would otherwise leave right behind it.
    const flushing = useRef<string | null>(null)
    // The message on its way stays first in line until the hub names its run (`queue.accepted`). A send
    // that falls back to ready without one (refused, cut by the app leaving the screen) leaves it there.
    const { leavingId, stayed } = queue
    const sendEnded = useRef(false)
    useEffect(() => {
        if (chat.status !== 'ready') {
            flushing.current = null
            sendEnded.current = leavingId !== null
            return
        }
        if (!sendEnded.current) return
        sendEnded.current = false
        if (leavingId !== null) stayed()
    }, [chat.status, leavingId, stayed])
    useEffect(() => {
        if (!canFlush || !queued || queued.id === queue.editingId || flushing.current || leavingId) return
        if (restoredQueue && !(restoredJudged.current?.key === restoredKey && restoredJudged.current.kept)) return
        flushing.current = queued.id
        onFlush()
        queuedSendRef.current = true
        queue.leave(queued.id)
        chat.send(queued.text, undefined, { queued: true })
    }, [canFlush, queued, leavingId, restoredQueue, restoredKey, queue, chat, onFlush, queuedSendRef])

    // A queue found at load and not judged yet (another run held the conversation, or a draft was
    // written) is the person's to send: the tap decides, or the stop would leave nothing behind it.
    const keepRestored = () => {
        if (restoredQueue) restoredJudged.current = { key: restoredKey, kept: true }
    }
    const release = () => {
        keepRestored()
        chat.clearError()
    }
    const sendNow = async (id: string) => {
        keepRestored()
        queue.promote(id)
        setStopping(true)
        await stopRun()
        setStopping(false)
    }

    return { queued, stopping, sendNow, release }
}
