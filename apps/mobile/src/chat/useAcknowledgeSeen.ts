import type { SessionStatus } from '@rerun/contracts'
import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'

import { acknowledgeAlert } from '@/api/chat'
import type { Caller } from '@/api/client'
import { useStableCallback } from '@/lib/use-stable-callback'

type Seen = {
    caller: Caller | null
    sessionId: string | null
    status: SessionStatus | null
    // The transcript is read, no run holds the conversation, and what it says is on screen, the card of
    // an error or the message of a heads-up: one nobody could read is left for the coworker's mark to tell.
    shown: boolean
    // On top of the stack: a conversation covered by a thread or a sheet is not in front of anyone.
    focused: boolean
    onAcknowledged: () => void
}

const READ_ON_SIGHT = new Set<SessionStatus>(['error', 'awaiting_ack'])

// A conversation that stopped on an error, or left a heads-up, is set back to rest once it is in front of
// the person, on top and with the app in the foreground, as the web does: the coworker's mark has said what
// it had to (RER-1328, RER-1899). Once per conversation; one that fails or speaks up again waits anew and is
// acknowledged again when next seen.
export function useAcknowledgeSeen({ caller, sessionId, status, shown, focused, onAcknowledged }: Seen) {
    const [appActive, setAppActive] = useState(AppState.currentState === 'active')
    useEffect(() => {
        const subscription = AppState.addEventListener('change', state => setAppActive(state === 'active'))
        return () => subscription.remove()
    }, [])

    const acknowledged = useStableCallback(onAcknowledged)
    const sent = useRef<string | null>(null)
    const accessToken = caller?.accessToken
    const workspaceId = caller?.workspaceId
    useEffect(() => {
        if (!status || !READ_ON_SIGHT.has(status)) {
            sent.current = null
            return
        }
        const waiting = `${sessionId}:${status}`
        if (!accessToken || !workspaceId || !sessionId || !shown || !focused || !appActive || sent.current === waiting) return
        sent.current = waiting
        acknowledgeAlert({ accessToken, workspaceId }, sessionId).then(acknowledged, () => {
            sent.current = null
        })
    }, [status, accessToken, workspaceId, sessionId, shown, focused, appActive, acknowledged])
}
