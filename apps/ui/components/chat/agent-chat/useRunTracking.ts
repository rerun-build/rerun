'use client'

import { track } from '@rerun/analytics/client'
import { useEffect, useRef, type RefObject } from 'react'

import { classifyChatError, unwrapChatError } from '@/lib/chat-error'

// The runs of a coworker's conversation, as the product analytics count them.
export function useRunTracking({ agentId, status, runError, replayedRunErrorRef }: { agentId: string; status: string; runError: string | null; replayedRunErrorRef: RefObject<string | null> }) {
    const prevStatusRef = useRef(status)
    useEffect(() => {
        if (status === 'submitted' && prevStatusRef.current !== 'submitted') {
            track('agent_run_started', { agent_id: agentId })
        }
        prevStatusRef.current = status
    }, [status, agentId])

    const prevRunErrorRef = useRef<string | null>(null)
    useEffect(() => {
        // A run that reached the engine is reported by the hub when it ends. A budget refusal can stop
        // the request before any run exists, so that one is only visible from here.
        if (runError && !prevRunErrorRef.current && runError !== replayedRunErrorRef.current && classifyChatError(unwrapChatError(runError)) === 'budget') {
            track('agent_run_failed', { agent_id: agentId, error_type: 'budget_exhausted' })
        }
        prevRunErrorRef.current = runError
    }, [runError, agentId, replayedRunErrorRef])
}
