'use client'

import { bestEffort } from '@rerun/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'

import { readBootPart } from '@/lib/boot/read-boot-part'
import type { MentionComputer } from '@/components/chat/MentionAutocomplete'

const FRESH_MS = 10_000

// The computers `#` offers in a composer: read once, and again when `#` is typed after a while, so
// the state beside each one is the one the box gives now. `null` until a read has answered.
export function useMentionComputers(): { computers: MentionComputer[] | null; refresh: () => void } {
    const [computers, setComputers] = useState<MentionComputer[] | null>(null)
    const readAt = useRef(0)

    const refresh = useCallback(() => {
        if (Date.now() - readAt.current < FRESH_MS) return
        readAt.current = Date.now()
        bestEffort(
            readBootPart('mentionComputers').then(res => {
                if (res.ok) setComputers(res.computers.map(({ id, name, handle, os, status }) => ({ id, name, handle, os, status })))
            }),
            'computers to mention not read',
        )
    }, [])

    useEffect(refresh, [refresh])

    return { computers, refresh }
}
