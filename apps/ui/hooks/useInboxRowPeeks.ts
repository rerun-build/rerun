'use client'

import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { getCatalogServicesBySlugsAction } from '@/app/api/_actions/services.actions'
import { peekPendingRequestsAction } from '@/app/api/_actions/session.actions'
import type { InboxItem } from '@/hooks/useInboxItems'
import type { InboxPeek } from '@/hooks/useInboxPeek'
import { pendingServices } from '@/lib/chat-hitl'
import type { PendingRequestPeek } from '@/lib/chat/pending-request-peek'

export type InboxRowPeeks = {
    peekOf: (item: InboxItem) => InboxPeek
    /** The catalog's name of the app a row asks to connect, once read. */
    appNameOf: (slug: string) => string | null
}

/** Set by the inbox around its list: a row without it reads its request on its own. */
export const InboxRowPeeksContext = createContext<InboxRowPeeks | null>(null)

const ROW_DECISION_STATUSES = new Set(['awaiting_question', 'awaiting_approval', 'awaiting_connector'])

const LOADING: InboxPeek = { state: 'loading' }

const takesDecision = (item: InboxItem) => !item.mention && !item.sessionIds && ROW_DECISION_STATUSES.has(item.status)

// A conversation that asks again moves its status or its date: a new key, read again.
const keyOf = (item: InboxItem) => `${item.id}@${item.status}@${item.updatedAt ?? ''}`

/** The one app a request asks to connect, which its row's button names. */
export function connectSlugOf(peek: InboxPeek): string | null {
    const pending = peek.state === 'ready' ? peek.peek.pending : null
    const services = pending?.kind === 'service' ? pendingServices(pending.input) : []
    return services.length === 1 ? services[0].slug : null
}

/**
 * What every row of « Needs you » waits on, read in one call while the list is open, then the names of
 * the apps they ask to connect in one more: a server action per row would queue them one after the other.
 */
export function useInboxRowPeeks(items: InboxItem[], enabled: boolean): InboxRowPeeks {
    const [peeks, setPeeks] = useState<ReadonlyMap<string, InboxPeek>>(() => new Map())
    const [appNames, setAppNames] = useState<ReadonlyMap<string, string>>(() => new Map())
    const requested = useRef(new Set<string>())
    const namesRequested = useRef(new Set<string>())
    const rows = useMemo(() => items.filter(takesDecision), [items])

    useEffect(() => {
        if (!enabled) return
        const fresh = rows.filter(item => !requested.current.has(keyOf(item)))
        if (fresh.length === 0) return
        for (const item of fresh) requested.current.add(keyOf(item))
        void peekPendingRequestsAction(fresh.map(item => ({ agentId: item.agentId, sessionId: item.id })))
            .catch((): Record<string, PendingRequestPeek | null> => ({}))
            .then(read =>
                setPeeks(previous => {
                    const next = new Map(previous)
                    for (const item of fresh) {
                        const peek = read[item.id]
                        next.set(keyOf(item), peek ? { state: 'ready', sessionId: item.id, peek } : { state: 'unreadable' })
                    }
                    return next
                })
            )
    }, [enabled, rows])

    const slugs = useMemo(() => [...new Set([...peeks.values()].map(connectSlugOf).filter(slug => slug !== null))], [peeks])
    useEffect(() => {
        const fresh = slugs.filter(slug => !namesRequested.current.has(slug))
        if (fresh.length === 0) return
        for (const slug of fresh) namesRequested.current.add(slug)
        void getCatalogServicesBySlugsAction(fresh).then(services =>
            setAppNames(previous => {
                const next = new Map(previous)
                for (const service of services) next.set(service.slug, service.name)
                return next
            })
        )
    }, [slugs])

    const peekOf = useCallback((item: InboxItem) => peeks.get(keyOf(item)) ?? LOADING, [peeks])
    const appNameOf = useCallback((slug: string) => appNames.get(slug) ?? null, [appNames])
    return useMemo(() => ({ peekOf, appNameOf }), [peekOf, appNameOf])
}
