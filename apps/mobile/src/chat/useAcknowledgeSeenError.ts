import type { SessionStatus } from '@rerun/contracts'
import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'

import { acknowledgeAlert } from '@/api/chat'
import type { Caller } from '@/api/client'
import { useStableCallback } from '@/lib/use-stable-callback'

type SeenError = {
    caller: Caller | null
    sessionId: string | null
    status: SessionStatus | null
    // The transcript is read, no run holds the conversation, and the card that says why it stopped is
    // on screen: an error nobody could read is left for the coworker's red mark to tell.
    shown: boolean
    // On top of the stack: a conversation covered by a thread or a sheet is not in front of anyone.
    focused: boolean
    onAcknowledged: () => void
}

// A conversation that stopped on an error is set back to rest once it is in front of the person, on top
// and with the app in the foreground, as the web does: the coworker's red mark has said what it had to
// (RER-1328). Once per conversation; one that fails again is in error anew and is acknowledged again
// when next seen.
export function useAcknowledgeSeenError({ caller, sessionId, status, shown, focused, onAcknowledged }: SeenError) {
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
        if (status !== 'error') {
            sent.current = null
            return
        }
        if (!accessToken || !workspaceId || !sessionId || !shown || !focused || !appActive || sent.current === sessionId) return
        sent.current = sessionId
        acknowledgeAlert({ accessToken, workspaceId }, sessionId).then(acknowledged, () => {
            sent.current = null
        })
    }, [status, accessToken, workspaceId, sessionId, shown, focused, appActive, acknowledged])
}
