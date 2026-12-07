'use client'

import { useCallback, useEffect, useRef } from 'react'

import { useBudgetNotice } from '@/components/chat/ConversationErrorNotice'
import { useRerunCredit } from '@/hooks/useRerunCredit'
import { classifyChatError, unwrapChatError } from '@/lib/chat-error'

/**
 * A failure read back from the engine on reopening, rather than one this tab just streamed. It was
 * reported when it happened, and a budget refusal is over once the credit has room again: a payment
 * made since must not meet the same notice on the way back.
 */
export function useReplayedRunError({ status, setRunError }: { status: string; setRunError: (text: string | null) => void }) {
    const rerunCredit = useRerunCredit()
    const budgetNotice = useBudgetNotice()
    const creditHasRoom = !rerunCredit.paused && rerunCredit.budgetMicros > rerunCredit.usedMicros
    const creditHasRoomRef = useRef(creditHasRoom)
    useEffect(() => {
        creditHasRoomRef.current = creditHasRoom
    }, [creditHasRoom])
    const replayedRunErrorRef = useRef<string | null>(null)
    const showReplayedRunError = useCallback(
        (error: string) => {
            if (creditHasRoomRef.current && classifyChatError(unwrapChatError(error)) === 'budget') return
            replayedRunErrorRef.current = error
            setRunError(error)
        },
        [setRunError]
    )

    // Clear a previously surfaced run error whenever a fresh turn starts, so a stale failure banner
    // never lingers. Another conversation starts without one.
    useEffect(() => {
        if (status !== 'submitted' && status !== 'streaming') return
        setRunError(null)
        replayedRunErrorRef.current = null
    }, [status, setRunError])

    return { budgetNotice, creditHasRoom, replayedRunErrorRef, showReplayedRunError }
}
