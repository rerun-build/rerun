'use client'

import type { UIMessage } from 'ai'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { acknowledgeSessionAlertAction, runHeldMessageAction } from '@/app/api/_actions/session.actions'
import { useErrorText } from '@/hooks/useErrorText'
import { findPendingAlert } from '@/lib/chat-hitl'
import { createClient } from '@/supabase/client'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

type SessionStatus = 'working' | 'idle' | 'error'

/**
 * The alert a coworker raised in the conversation, still unread. One the person has in front of them is
 * read by that alone and stays where it was said; only a message held back, which waits for a choice, or
 * an alert the last turn does not show is pinned, to be marked read or run anyway.
 */
export function useAlertAcknowledge({
    sessionId,
    alertPending,
    messages,
    settled = false,
    onAlertSeen,
    onSessionStatusChange,
    onRunStarted,
}: {
    sessionId: string | null
    alertPending: boolean
    messages: UIMessage[]
    // The history is read and no run is under way: what the transcript shows is what there is.
    settled?: boolean
    // Given only while the conversation is in front of the person.
    onAlertSeen?: () => void
    onSessionStatusChange?: (sessionId: string, status: SessionStatus) => void
    // For a chat that follows a run itself rather than through the conversation's status.
    onRunStarted?: (runId: string) => void
}) {
    const errorText = useErrorText()

    // An alert never stopped the run, so it is the session status, not the shape of the transcript,
    // that says whether one is still unread. A held one stays pinned while the agent keeps working.
    const unread = useMemo(() => (alertPending ? findPendingAlert(messages) : null), [alertPending, messages])
    const pendingAlert = unread && (unread.held || (settled && unread.toolCallId === null)) ? unread : null
    const pinned = pendingAlert !== null

    // Once per alert: a read that failed to be written is left unread rather than tried over and over.
    const shownCallId = unread && !unread.held && settled ? unread.toolCallId : null
    const seenCallId = useRef<string | null>(null)
    useEffect(() => {
        if (!shownCallId || !onAlertSeen || seenCallId.current === shownCallId) return
        seenCallId.current = shownCallId
        onAlertSeen()
    }, [shownCallId, onAlertSeen])

    const [acknowledging, setAcknowledging] = useState(false)

    // Same value the "To handle" tab shows next to the session, so both surfaces agree on when the
    // agent asked for attention. Tagged with its session so switching conversations never shows the
    // previous one's time while the new fetch is in flight.
    const [alertAt, setAlertAt] = useState<{ sessionId: string; at: string | null } | null>(null)
    const pendingAlertToolCallId = pendingAlert?.toolCallId ?? null
    useEffect(() => {
        if (!pinned || !sessionId) return
        let cancelled = false
        void selectMaybeSingle(createClient(), 'sessions', ['updated_at'] as const, { id: sessionId }).then(({ data }) => {
            if (!cancelled) setAlertAt({ sessionId, at: data?.updated_at ?? null })
        })
        return () => {
            cancelled = true
        }
    }, [pinned, sessionId, pendingAlertToolCallId])

    const acknowledgeAlert = useCallback(async () => {
        if (!sessionId) return
        setAcknowledging(true)
        try {
            await acknowledgeSessionAlertAction(sessionId)
            onSessionStatusChange?.(sessionId, 'idle')
        } finally {
            setAcknowledging(false)
        }
    }, [sessionId, onSessionStatusChange])

    // A held message runs on the engine as its trigger would have, and this chat attaches to that run
    // once the conversation reads as working.
    const [runningAnyway, setRunningAnyway] = useState(false)
    const runHeldAnyway = useCallback(async () => {
        if (!sessionId) return
        setRunningAnyway(true)
        try {
            const result = await runHeldMessageAction(sessionId)
            // Refused (the coworker is off, the credit is out, a run is under way): the message stays held.
            if (!result.ok) return void toast.error(errorText(result))
            onSessionStatusChange?.(sessionId, result.ran ? 'working' : 'idle')
            if (result.runId) onRunStarted?.(result.runId)
        } finally {
            setRunningAnyway(false)
        }
    }, [sessionId, onSessionStatusChange, onRunStarted, errorText])

    return { pendingAlert, alertAt: alertAt?.sessionId === sessionId ? alertAt.at : null, acknowledging, acknowledgeAlert, runningAnyway, runHeldAnyway }
}
