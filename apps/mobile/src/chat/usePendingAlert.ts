import { findPendingAlert, type PendingAlert, type SessionStatus } from '@rerun/contracts'
import { useState } from 'react'

import { acknowledgeAlert, runHeldMessage } from '@/api/chat'
import type { Caller } from '@/api/client'
import type { useCoworkerChat } from '@/chat/useCoworkerChat'

type PendingAlertOptions = {
    caller: Caller | null
    chat: Pick<ReturnType<typeof useCoworkerChat>, 'messages' | 'sessionId' | 'retry'>
    status: SessionStatus | null
    settled: boolean
    onStatusChange: () => void
}

const keyOf = (alert: PendingAlert) => alert.toolCallId ?? alert.message

// The alert the conversation waits on until it is read. A heads-up is read where the coworker said it, by
// being on screen (`readInPlace`, see useAcknowledgeSeen); only a message held before it ran, or an alert the
// last turn does not show, is pinned, with its two answers: marked as read, or run anyway. It leaves at
// once, before the status is read again.
export function usePendingAlert({ caller, chat, status, settled, onStatusChange }: PendingAlertOptions) {
    const [acknowledged, setAcknowledged] = useState<string | null>(null)
    // Two alerts the transcript does not show read alike: the next one is not the one already read.
    if (status !== 'awaiting_ack' && acknowledged !== null) setAcknowledged(null)
    const pending = status === 'awaiting_ack' && settled ? findPendingAlert(chat.messages) : null
    const readInPlace = pending !== null && !pending.held && pending.toolCallId !== null
    const alert = pending && !readInPlace && keyOf(pending) !== acknowledged ? pending : null
    const acknowledge = async (shown: PendingAlert) => {
        if (!caller || !chat.sessionId) return
        await acknowledgeAlert(caller, chat.sessionId)
        setAcknowledged(keyOf(shown))
        onStatusChange()
    }
    // The run writes the held message again under a new id, so the conversation is read again before it is followed.
    const runHeld = async (shown: PendingAlert) => {
        if (!caller || !chat.sessionId) return
        await runHeldMessage(caller, chat.sessionId)
        setAcknowledged(keyOf(shown))
        chat.retry()
        onStatusChange()
    }
    return { alert, readInPlace, acknowledge, runHeld }
}
