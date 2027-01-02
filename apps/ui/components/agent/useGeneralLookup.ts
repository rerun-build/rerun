'use client'

import { reportBestEffortFailure } from '@rerun/contracts'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { SessionTabs } from '@/hooks/useSessionTabs'
import { dropKeptGeneral, keepGeneral, keptGeneral } from '@/lib/chat/kept-conversations'
import { fetchGeneralSession } from '@/lib/chat/session-snapshot'

type GeneralLookupOptions = Pick<SessionTabs, 'setGeneralSessionId' | 'startGeneralOver'> & { agentId: string; generalId: string | null }

/**
 * General's row exists once someone has spoken in it; until then its tab opens on nothing. One known from
 * last time opens at once, and the read still has the last word. One opened or reset after this read
 * arrives through the sessions channel, and is read again (`readGeneral`) when that channel comes back: a
 * change made meanwhile sent no event this tab heard.
 */
export function useGeneralLookup({ agentId, generalId, setGeneralSessionId, startGeneralOver }: GeneralLookupOptions) {
    useLayoutEffect(() => {
        const known = keptGeneral(agentId)
        if (known) setGeneralSessionId(known)
    }, [agentId, setGeneralSessionId])

    const shownRef = useRef<string | null>(null)
    useEffect(() => {
        if (generalId) keepGeneral(agentId, generalId)
        else if (shownRef.current) dropKeptGeneral(agentId)
        shownRef.current = generalId
    }, [agentId, generalId])

    const readGeneral = useCallback(
        (alive: () => boolean = () => true) =>
            fetchGeneralSession(agentId).then(general => {
                const shown = shownRef.current
                if (!alive() || (general?.id ?? null) === shown) return
                if (shown) startGeneralOver()
                if (general) setGeneralSessionId(general.id)
            }),
        [agentId, setGeneralSessionId, startGeneralOver]
    )
    const [lookedUp, setLookedUp] = useState(false)
    useEffect(() => {
        let alive = true
        readGeneral(() => alive)
            .catch((error: unknown) => reportBestEffortFailure(error, 'general not read', { agentId }))
            .finally(() => alive && setLookedUp(true))
        return () => {
            alive = false
        }
    }, [agentId, readGeneral])

    return { readGeneral, lookedUp }
}
