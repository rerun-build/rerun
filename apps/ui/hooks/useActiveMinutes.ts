'use client'

import { pageAttention } from '@/lib/desktop-shell/attention'
import { shouldBeat } from '@/lib/notifications/presence'
import { useEffect, useState } from 'react'

import { useLastInteraction } from './useLastInteraction'

const MINUTE_MS = 60_000

const activeMinutesKey = (workspaceId: number) => `rerun:active-minutes:${workspaceId}`

function stored(workspaceId: number): number {
    const value = Number(window.localStorage.getItem(activeMinutesKey(workspaceId)))
    return Number.isFinite(value) && value > 0 ? value : 0
}

// Minutes this device spent in a workspace with the app on screen and touched in the last five,
// added up across visits (`activeMinutes`) and for this visit alone (`sessionMinutes`), read at each
// minute counted (`at`). Nothing is read before the first one: a caller waits for it anyway.
export function useActiveMinutes(workspaceId: number) {
    const { lastInteractionRef } = useLastInteraction(true)
    const [minutes, setMinutes] = useState({ activeMinutes: 0, sessionMinutes: 0, at: 0 })

    useEffect(() => {
        let session = 0
        const timer = window.setInterval(() => {
            const now = Date.now()
            if (!shouldBeat({ visible: pageAttention() !== 'hidden', lastInteractionAt: lastInteractionRef.current, now })) return
            const active = stored(workspaceId) + 1
            session += 1
            window.localStorage.setItem(activeMinutesKey(workspaceId), String(active))
            setMinutes({ activeMinutes: active, sessionMinutes: session, at: now })
        }, MINUTE_MS)
        return () => window.clearInterval(timer)
    }, [workspaceId, lastInteractionRef])

    return minutes
}
