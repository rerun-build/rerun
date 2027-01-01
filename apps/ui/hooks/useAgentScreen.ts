import { useCallback, useEffect, useState } from 'react'

import { openDesktop } from '@/lib/desktop/open-desktop'

export type AgentScreen = { status: 'loading' } | { status: 'live'; socketUrl: string } | { status: 'error' } | { status: 'disconnected' }

// A connection to watch an agent's screen, opened on mount. Its ticket only lives a minute, so
// watching again means mounting again.
export function useAgentScreen(agentId: string): { screen: AgentScreen; onDisconnect: (reached: boolean) => void } {
    const [screen, setScreen] = useState<AgentScreen>({ status: 'loading' })

    useEffect(() => {
        const opening = new AbortController()
        void openDesktop(agentId, 'watch', opening.signal).then(opened => {
            if (!opening.signal.aborted) setScreen(opened.ok ? { status: 'live', socketUrl: opened.socketUrl } : { status: 'error' })
        })
        return () => opening.abort()
    }, [agentId])

    const onDisconnect = useCallback((reached: boolean) => setScreen({ status: reached ? 'disconnected' : 'error' }), [])

    return { screen, onDisconnect }
}
