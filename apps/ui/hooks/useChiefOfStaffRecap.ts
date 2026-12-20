'use client'

import { isChiefOfStaffRecap } from '@rerun/contracts'
import type { ChiefOfStaffRecap } from '@rerun/ui/inbox'
import { useEffect, useMemo, useState } from 'react'

import { loadCheckinPointsAction } from '@/app/api/_actions/foreman-checkins.actions'
import type { InboxItem } from '@/hooks/useInboxItems'

/** The newest thing the Chief of Staff has to tell on its own, with its points, once they are read. */
export function useChiefOfStaffRecap(feed: readonly InboxItem[]): ChiefOfStaffRecap | null {
    const latest = useMemo(() => feed.filter(isChiefOfStaffRecap).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))[0] ?? null, [feed])
    const latestId = latest?.id ?? null
    const [points, setPoints] = useState<{ id: string; items: string[] } | null>(null)

    useEffect(() => {
        if (!latestId) return
        let cancelled = false
        void loadCheckinPointsAction(latestId).then(items => {
            if (!cancelled) setPoints({ id: latestId, items })
        })
        return () => {
            cancelled = true
        }
    }, [latestId])

    const title = latest?.title ?? null
    const items = points && points.id === latestId ? points.items : null
    return useMemo(() => (latestId && title !== null && items ? { id: latestId, title, items } : null), [latestId, title, items])
}
