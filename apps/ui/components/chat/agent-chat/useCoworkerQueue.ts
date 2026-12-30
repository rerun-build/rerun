'use client'

import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { toast } from 'sonner'

import type { ConversationHandle } from '@/components/ai-elements/conversation'
import type { ChatComposerHandle } from '@/components/chat/ChatComposer'
import type { useQueuedMessage } from '@/hooks/useQueuedMessage'
import { useQueuedFlush } from '@/hooks/useQueuedFlush'
import { mergeQueued, shouldFlush, shouldKeepQueue } from '@/lib/chat/queued-message'
import { browserPermission } from '@/lib/notifications/browser'

type CoworkerQueueOptions = {
    active: boolean
    sessionId: string | null
    queue: ReturnType<typeof useQueuedMessage>
    status: string
    // Whether the conversation is busy at all, this tab's own stream, the board's session or a chase.
    busy: boolean
    stopping: boolean
    uploading: boolean
    hasError: boolean
    // What the run holding the conversation is known as: the one attached to, the one this tab
    // streams, and the one the snapshot named (undefined until the engine has answered).
    attachRunId: string | null
    activeRunIdRef: RefObject<string | null>
    snapshotRun: { sessionId: string; runId: string | null } | null
    composerRef: RefObject<ChatComposerHandle | null>
    conversationRef: RefObject<ConversationHandle | null>
    send: (message: { text: string }, options?: { body?: Record<string, unknown> }) => boolean
    stopRun: () => Promise<boolean>
    // A run that already failed, in this tab or before it, would otherwise keep the flush from firing.
    clearFailure: () => void
    askNotificationPermission: () => void
    onMessageSent?: () => void
}

/**
 * The messages a coworker's conversation holds while a run is under way: what was found waiting when
 * the chat opened, judged once, the message first in line let go once the conversation is free, and
 * Send now, which ends the run holding it.
 */
export function useCoworkerQueue({ active, sessionId, queue: queueState, status, busy, stopping, uploading, hasError, attachRunId, activeRunIdRef, snapshotRun, composerRef, conversationRef, send, stopRun, clearFailure, askNotificationPermission, onMessageSent }: CoworkerQueueOptions) {
    const t = useTranslations('chat.agentChat')
    const { queue, restoredIds, leavingId, editingId, editDraftRef, startEdit, cancelEdit, saveEdit, enqueue, remove, leave, stayed, promote, move, clear, claimFlush, isEditedElsewhere } = queueState
    const queued = queue[0] ?? null
    const onMessageSentRef = useRef(onMessageSent)
    onMessageSentRef.current = onMessageSent

    // What was already waiting when the chat opened, and whether it was judged still worth sending.
    const restoredKey = restoredIds.join(' ')
    const restoredQueue = queue.some(item => restoredIds.includes(item.id))
    const restoredJudgedRef = useRef<{ key: string; kept: boolean } | null>(null)
    const flushingRef = useRef<string | null>(null)

    // A queue found waiting when the chat opened only stays waiting while the run it was queued
    // behind is still the one running. Otherwise a tab reopened days later would fire off, on its
    // own, messages nobody is expecting anymore: they go back to the composer instead, as one draft.
    // Judged once, before anything of it may leave: kept, it then leaves one message per run, while
    // `attachRunId` still names the first run long after the next ones have started.
    useEffect(() => {
        if (!active || !restoredQueue || restoredJudgedRef.current?.key === restoredKey || flushingRef.current || stopping || editingId !== null) return
        if (isEditedElsewhere()) {
            restoredJudgedRef.current = { key: restoredKey, kept: true }
            return
        }
        const engineRunId = snapshotRun && snapshotRun.sessionId === sessionId ? snapshotRun.runId : undefined
        const activeRunId = attachRunId ?? activeRunIdRef.current ?? engineRunId ?? null
        // A reload reads the conversation as busy before it knows which run is holding it, and knows
        // nothing of it before the engine has answered: only then may the queue go back.
        if (activeRunId === null && (busy || engineRunId === undefined)) return
        if (shouldKeepQueue(queue, activeRunId)) {
            restoredJudgedRef.current = { key: restoredKey, kept: true }
            return
        }
        // A composer the user already typed in keeps the queue on screen, for them to decide.
        if (!composerRef.current?.restore(mergeQueued(queue))) return
        restoredJudgedRef.current = { key: restoredKey, kept: false }
        clear()
    }, [queue, restoredQueue, restoredKey, active, sessionId, attachRunId, snapshotRun, busy, stopping, editingId, isEditedElsewhere, clear, activeRunIdRef, composerRef])

    // The queued message leaves as soon as the conversation is free again. The engine only drops
    // its session claim once the run has torn its provider down, well after this stream closed, so
    // the send often lands on a 409 first: the route retries, and the message stays first in line
    // until the hub names the run it started (`queue.accepted`, read with the answer's headers).
    // `stopping` holds it until the stop has answered, whichever button asked for it: `stopStream()`
    // frees this tab at once, while the engine is still cancelling the session's runs, the one this
    // message would start included.
    useQueuedFlush({
        flushingRef,
        queued,
        canFlush: shouldFlush({ queued, busy: busy || stopping, uploading, status, hasError }),
        editingId,
        status,
        mayLeave: () => !restoredQueue || (restoredJudgedRef.current?.key === restoredKey && restoredJudgedRef.current.kept),
        claimFlush,
        send: text => send({ text }, { body: { queued: true } }),
        onSent: id => {
            leave(id)
            onMessageSentRef.current?.()
        },
        leavingId,
        onStayed: stayed,
    })

    // The person asks for a message to leave: neither a queue found at load and not judged yet (a draft
    // kept it out of the composer) nor a run that failed holds it any longer.
    const letGo = useCallback(() => {
        if (restoredQueue) restoredJudgedRef.current = { key: restoredKey, kept: true }
        clearFailure()
    }, [restoredQueue, restoredKey, clearFailure])

    // Sending a queued message right away means ending the run holding the conversation. The send
    // itself is left to the flush: starting a request in the same tick as `stopStream()` would leave
    // two streams writing into the same transcript. `null`: the message ⌘↵ just put first in line.
    const sendQueuedNow = useCallback(
        async (id: string | null) => {
            if (id !== null && !queued) return
            letGo()
            // Only the message picked leaves: it goes first in line, the others keep waiting behind it.
            if (id !== null) promote(id)
            const stopped = await stopRun()
            if (!stopped) toast.error(t('stopFailed'))
        },
        [queued, letGo, promote, stopRun, t]
    )

    // With no run to wait for, saving the message first in line sends it.
    const saveQueuedEdit = useCallback(
        (id: string, text: string) => {
            saveEdit(id, text)
            if (id === queued?.id && !busy) letGo()
        },
        [saveEdit, queued, busy, letGo]
    )

    const enqueueFromComposer = useCallback(
        (text: string, options?: { sendNow?: boolean }) => {
            // Asked here, while the click is still a user activation: a queued message never goes
            // through the send, which is where the prompt is raised for a message that leaves.
            if (browserPermission() === 'default') askNotificationPermission()
            enqueue(text, activeRunIdRef.current, { front: options?.sendNow })
            conversationRef.current?.scrollToBottom()
            if (options?.sendNow) void sendQueuedNow(null)
        },
        [askNotificationPermission, enqueue, activeRunIdRef, conversationRef, sendQueuedNow]
    )

    // The message on its way already shows as its bubble in the transcript.
    const waiting = leavingId === null ? queue : queue.filter(item => item.id !== leavingId)
    return { items: waiting, pending: stopping, enqueue: enqueueFromComposer, onSendNow: (id: string) => void sendQueuedNow(id), onRemove: remove, onMove: move, onClear: clear, editingId, editDraftRef, onEdit: startEdit, onSaveEdit: saveQueuedEdit, onCancelEdit: cancelEdit }
}
