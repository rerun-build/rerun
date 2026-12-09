import type { Conversation } from '@rerun/contracts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { fetchGeneralThreads } from '@/api/chat'

import { GENERAL_THREAD_PAGE, generalThreadsOf, originChoices, threadsFrom, withOlderThreads, type OriginChoice, type OriginEntry, type ThreadItem } from './general-threads'

type Caller = { accessToken: string; workspaceId: number }

export type GeneralThreadFeed = { threads: ThreadItem[]; olderLeft: boolean; loadingOlder: boolean; loadOlder: () => Promise<void> }

// `origins`: what the Threads sheet's filter offers. `settled`: false while the first page of the
// origin picked is on its way.
export type FilteredThreadFeed = GeneralThreadFeed & { origins: OriginEntry[]; settled: boolean }

// The pages read from the hub for one origin. `cursor`: the `before` of the next page, null at the
// first thread, undefined until a page has been read.
type Pages = { origin: OriginChoice; threads: ThreadItem[]; cursor: string | null | undefined; failed: boolean }

const unread = (origin: OriginChoice): Pages => ({ origin, threads: [], cursor: undefined, failed: false })

const byNewest = (a: ThreadItem, b: ThreadItem) => b.createdAt.localeCompare(a.createdAt)

// A page that could not be read is asked again only after this long, at the next scroll.
const RETRY_MS = 5_000

/**
 * The threads General hangs between its messages, a page at a time from the newest, as on the web. The
 * newest come from the list of conversations the screen already holds and follows live; the older ones
 * are read from the hub as the person scrolls up to them.
 *
 * With an `origin`, only the threads it started. A list that holds every thread of the coworker is
 * filtered where it is; otherwise the hub reads that origin's pages, from its newest.
 */
export function useGeneralThreads(caller: Caller | null, agentId: string, conversations: readonly Conversation[], origin: OriginChoice = 'all'): FilteredThreadFeed {
    const listed = useMemo(() => generalThreadsOf(conversations), [conversations])
    const complete = listed.length <= GENERAL_THREAD_PAGE
    const filtered = origin !== 'all'
    const readsHub = filtered && !complete
    const newest = useMemo(() => (filtered ? threadsFrom(listed, origin) : listed.slice(0, GENERAL_THREAD_PAGE)), [listed, filtered, origin])
    const [read, setRead] = useState<Pages>(() => unread(origin))
    const pages = read.origin === origin ? read : unread(origin)
    const [loadingOlder, setLoadingOlder] = useState(false)
    const loading = useRef(false)
    const failedAt = useRef(0)
    // Read when a page is asked for: a token refreshed meanwhile is not a new list.
    const callerRef = useRef(caller)
    // A page that comes back once another origin is picked is dropped.
    const originRef = useRef(origin)
    useEffect(() => {
        callerRef.current = caller
        originRef.current = origin
    })

    const threads = useMemo(() => {
        const merged = withOlderThreads(newest, pages.threads)
        return filtered ? merged.sort(byNewest) : merged
    }, [newest, pages.threads, filtered])
    const olderLeft = readsHub ? pages.cursor !== null : filtered ? false : pages.cursor === undefined ? listed.length > GENERAL_THREAD_PAGE : pages.cursor !== null
    const oldest = threads.at(-1)?.createdAt
    const cursor = pages.cursor

    const loadOlder = useCallback(async () => {
        const caller = callerRef.current
        const before = filtered ? (cursor ?? undefined) : oldest
        if (!caller || !olderLeft || (!filtered && !before) || loading.current || Date.now() - failedAt.current < RETRY_MS) return
        loading.current = true
        setLoadingOlder(true)
        const keep = (update: (current: Pages) => Pages) => setRead(current => (originRef.current === origin ? update(current.origin === origin ? current : unread(origin)) : current))
        try {
            const page = await fetchGeneralThreads(caller, agentId, before, filtered ? origin : undefined)
            const known = new Set(threads.map(thread => thread.id))
            // A hub older than the filter sends every thread: it is filtered here.
            const fresh = threadsFrom(page.threads, origin).filter(thread => !known.has(thread.id))
            // Unfiltered, a page with nothing new (threads opened at the very same instant fill it) ends the
            // read. Filtered, the first page may hold only threads the list already shows: the read goes on
            // as long as the hub moves back.
            const next = filtered ? (page.before === before ? null : page.before) : fresh.length > 0 ? page.before : null
            keep(current => ({ ...current, threads: withOlderThreads(current.threads, fresh), cursor: next, failed: false }))
        } catch {
            failedAt.current = Date.now()
            keep(current => ({ ...current, failed: true }))
        } finally {
            loading.current = false
            setLoadingOlder(false)
        }
    }, [agentId, olderLeft, oldest, threads, filtered, origin, cursor])

    const firstPageDue = readsHub && pages.cursor === undefined && !pages.failed
    // A failure of the origin left behind does not hold back the first page of the one picked.
    useEffect(() => {
        failedAt.current = 0
    }, [origin])
    useEffect(() => {
        if (firstPageDue && !loadingOlder) void loadOlder()
    }, [firstPageDue, loadingOlder, loadOlder])

    const origins = useMemo(() => originChoices(listed, complete), [listed, complete])
    return useMemo(() => ({ threads, olderLeft, loadingOlder, loadOlder, origins, settled: !firstPageDue }), [threads, olderLeft, loadingOlder, loadOlder, origins, firstPageDue])
}
