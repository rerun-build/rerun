'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'

import type { QueuedMessage } from '@/lib/chat/queued-message'

type QueuedFlushOptions = {
    // The queued message this render already handed over. `status` only flips to `submitted` on the
    // next render, so without it the flush fires again and sends the message twice. The chat reads it
    // too, to leave a queue alone while one of its messages is leaving.
    flushingRef: RefObject<string | null>
    queued: QueuedMessage | null
    canFlush: boolean
    // The message being rewritten: first in line, it holds itself and everything behind it.
    editingId: string | null
    status: string
    // Whether the message first in line may leave now. Read when the flush runs rather than when the
    // chat renders: what was found waiting at load is judged by an effect that runs just before.
    mayLeave: () => boolean
    claimFlush: () => number
    // Whether the chat took the message: a refused send keeps it waiting.
    send: (text: string) => boolean
    onSent: (id: string) => void
    // The message on its way, still first in line until the hub names its run: nothing else leaves
    // meanwhile, and a send that falls back to ready without that run hands it back (`onStayed`, RER-1768).
    leavingId?: string | null
    onStayed?: () => void
}

/**
 * Lets the message first in line go as soon as the conversation is free again, once per message and
 * from one tab only: another tab on the conversation may be letting the queue go, or the next message
 * would leave into the run the first one just started. It is asked again once its hold runs out, in
 * case that tab is gone.
 */
export function useQueuedFlush({ flushingRef, queued, canFlush, editingId, status, mayLeave, claimFlush, send, onSent, leavingId = null, onStayed }: QueuedFlushOptions) {
    const sendEndedRef = useRef(false)
    useEffect(() => {
        if (status !== 'ready') {
            flushingRef.current = null
            sendEndedRef.current = leavingId !== null
            return
        }
        if (!sendEndedRef.current) return
        sendEndedRef.current = false
        if (leavingId !== null) onStayed?.()
    }, [status, flushingRef, leavingId, onStayed])

    const [flushRetry, setFlushRetry] = useState(0)
    useEffect(() => {
        if (!canFlush || !queued || queued.id === editingId || flushingRef.current || leavingId !== null || !mayLeave()) return
        const wait = claimFlush()
        if (wait > 0) {
            const timer = setTimeout(() => setFlushRetry(count => count + 1), wait)
            return () => clearTimeout(timer)
        }
        flushingRef.current = queued.id
        // Only let go of the message once the send has actually been taken.
        if (!send(queued.text)) {
            flushingRef.current = null
            return
        }
        onSent(queued.id)
    }, [canFlush, queued, editingId, flushingRef, leavingId, mayLeave, claimFlush, send, onSent, flushRetry])
}
