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

// The alert the conversation waits on until it is read, and its two answers: marked as read, or, for a
// message held before it ran, run anyway. It leaves at once, before the status is read again.
export function usePendingAlert({ caller, chat, status, settled, onStatusChange }: PendingAlertOptions) {
    const [acknowledged, setAcknowledged] = useState<string | null>(null)
    const pending = status === 'awaiting_ack' && settled ? findPendingAlert(chat.messages) : null
    const alert = pending && keyOf(pending) !== acknowledged ? pending : null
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
    return { alert, acknowledge, runHeld }
}
