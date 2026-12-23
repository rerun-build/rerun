'use client'

import type { UIMessage } from 'ai'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'

import { acknowledgeSessionAlertAction, runHeldMessageAction } from '@/app/api/_actions/session.actions'
import { useErrorText } from '@/hooks/useErrorText'
import { findPendingAlert } from '@/lib/chat-hitl'
import { createClient } from '@/supabase/client'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

type SessionStatus = 'working' | 'idle' | 'error'

/**
 * The alert a coworker raised in the conversation, still unread: when it asked, marking it read, and
 * running anyway the message it held back.
 */
export function useAlertAcknowledge({
    sessionId,
    alertPending,
    messages,
    onSessionStatusChange,
    onRunStarted,
}: {
    sessionId: string | null
    alertPending: boolean
    messages: UIMessage[]
    onSessionStatusChange?: (sessionId: string, status: SessionStatus) => void
    // For a chat that follows a run itself rather than through the conversation's status.
    onRunStarted?: (runId: string) => void
}) {
    const errorText = useErrorText()

    // An alert never stopped the run, so it is the session status, not the shape of the transcript,
    // that says whether one is still unread. It stays pinned while the agent keeps working.
    const pendingAlert = useMemo(() => (alertPending ? findPendingAlert(messages) : null), [alertPending, messages])
    const [acknowledging, setAcknowledging] = useState(false)

    // Same value the "To handle" tab shows next to the session, so both surfaces agree on when the
    // agent asked for attention. Tagged with its session so switching conversations never shows the
    // previous one's time while the new fetch is in flight.
    const [alertAt, setAlertAt] = useState<{ sessionId: string; at: string | null } | null>(null)
    const pendingAlertToolCallId = pendingAlert?.toolCallId ?? null
    useEffect(() => {
        if (!alertPending || !sessionId) return
        let cancelled = false
        void selectMaybeSingle(createClient(), 'sessions', ['updated_at'] as const, { id: sessionId }).then(({ data }) => {
            if (!cancelled) setAlertAt({ sessionId, at: data?.updated_at ?? null })
        })
        return () => {
            cancelled = true
        }
    }, [alertPending, sessionId, pendingAlertToolCallId])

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
