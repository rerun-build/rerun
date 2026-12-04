'use client'

import { useBoardStore } from '@/stores/board.store'
import { createClient } from '@/supabase/client'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { useEffect, useRef, useState } from 'react'

// When the run of a conversation, paused on a spent plan, carries on by itself. Live from the board's
// realtime sessions; read once from the row when the board does not hold the conversation (a reload,
// the Chief of Staff's). `enabled` keeps the read to the chats showing a usage limit. `onResumed` runs
// once the pause is lifted: the limit the chat still holds is over, and must not come back as a card.
// A pause that ended on the limit after all leaves the conversation in error, and the card stays.
export function useSessionLimitPause(sessionId: string | null | undefined, enabled: boolean, onResumed: () => void): string | null {
    const live = useBoardStore(s => s.sessions.find(entry => entry.id === sessionId)?.limitResumesAt)
    const liveStatus = useBoardStore(s => s.sessions.find(entry => entry.id === sessionId)?.status)
    const [read, setRead] = useState<{ sessionId: string; resumesAt: string | null } | null>(null)

    useEffect(() => {
        if (!enabled || !sessionId || live !== undefined) return
        let cancelled = false
        selectMaybeSingle(createClient(), 'sessions', ['limit_resumes_at'] as const, { id: sessionId }).then(({ data }) => {
            if (!cancelled) setRead({ sessionId, resumesAt: data?.limit_resumes_at ?? null })
        })
        return () => {
            cancelled = true
        }
    }, [enabled, sessionId, live])

    const resumesAt = live !== undefined ? live : read && read.sessionId === sessionId ? read.resumesAt : null

    const seen = useRef<{ sessionId: string | null | undefined; resumesAt: string | null }>({ sessionId, resumesAt })
    const onResumedRef = useRef(onResumed)
    useEffect(() => {
        onResumedRef.current = onResumed
    })
    useEffect(() => {
        const before = seen.current
        seen.current = { sessionId, resumesAt }
        if (before.sessionId === sessionId && before.resumesAt && !resumesAt && liveStatus !== 'error') onResumedRef.current()
    }, [sessionId, resumesAt, liveStatus])

    return resumesAt
}
