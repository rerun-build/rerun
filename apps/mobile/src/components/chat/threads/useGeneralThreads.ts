import type { Conversation } from '@rerun/contracts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { fetchGeneralThreads } from '@/api/chat'

import { GENERAL_THREAD_PAGE, generalThreadsOf, threadsIn, withOlderThreads, type ThreadFilter, type ThreadItem } from './general-threads'

type Caller = { accessToken: string; workspaceId: number }

export type GeneralThreadFeed = { threads: ThreadItem[]; olderLeft: boolean; loadingOlder: boolean; loadOlder: () => Promise<void> }

// `settled`: false while the first page of the place picked is on its way.
export type FilteredThreadFeed = GeneralThreadFeed & { settled: boolean }

// The pages read from the hub for one filter, by its key. `cursor`: the `before` of the next page, null
// at the first thread, undefined until a page has been read.
type Pages = { key: string; threads: ThreadItem[]; cursor: string | null | undefined; failed: boolean }

const unread = (key: string): Pages => ({ key, threads: [], cursor: undefined, failed: false })

const NO_FILTER: ThreadFilter = {}

const byNewest = (a: ThreadItem, b: ThreadItem) => b.createdAt.localeCompare(a.createdAt)

// A page that could not be read is asked again only after this long, at the next scroll.
const RETRY_MS = 5_000

/**
 * The threads General hangs between its messages, a page at a time from the newest, as on the web. The
 * newest come from the list of conversations the screen already holds and follows live; the older ones
 * are read from the hub as the person scrolls up to them.
 *
 * With a `filter`, only the threads one origin started or the runs of one routine. A list that holds
 * every thread of the coworker is filtered where it is; otherwise the hub reads that place's pages,
 * from its newest.
 */
export function useGeneralThreads(caller: Caller | null, agentId: string, conversations: readonly Conversation[], filter: ThreadFilter = NO_FILTER): FilteredThreadFeed {
    const listed = useMemo(() => generalThreadsOf(conversations), [conversations])
    // The list holds every thread touched since its oldest conversation was: the hub reads a place's
    // older threads from there, never again through the ones already shown.
    const heldSince = useMemo(() => conversations.reduce<string | undefined>((min, conversation) => (conversation.kind !== 'thread' || (min !== undefined && conversation.updatedAt >= min) ? min : conversation.updatedAt), undefined), [conversations])
    const complete = listed.length <= GENERAL_THREAD_PAGE
    // The filter is read through its key: an object in the deps would read the hub on every render.
    const key = JSON.stringify(filter)
    const filtered = !!filter.origin || !!filter.routine
    const readsHub = filtered && !complete
    const newest = useMemo(() => (filtered ? threadsIn(listed, JSON.parse(key) as ThreadFilter) : listed.slice(0, GENERAL_THREAD_PAGE)), [listed, filtered, key])
    const [read, setRead] = useState<Pages>(() => unread(key))
    const pages = read.key === key ? read : unread(key)
    const [loadingOlder, setLoadingOlder] = useState(false)
    const loading = useRef(false)
    const failedAt = useRef(0)
    // Read when a page is asked for: a token refreshed meanwhile is not a new list.
    const callerRef = useRef(caller)
    // A page that comes back once another place is picked is dropped.
    const keyRef = useRef(key)
    useEffect(() => {
        callerRef.current = caller
        keyRef.current = key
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
        const before = filtered ? (cursor === undefined ? heldSince : (cursor ?? undefined)) : oldest
        if (!caller || !olderLeft || (!filtered && !before) || loading.current || Date.now() - failedAt.current < RETRY_MS) return
        loading.current = true
        setLoadingOlder(true)
        const keep = (update: (current: Pages) => Pages) => setRead(current => (keyRef.current === key ? update(current.key === key ? current : unread(key)) : current))
        const asked = JSON.parse(key) as ThreadFilter
        try {
            const page = await fetchGeneralThreads(caller, agentId, before, asked.origin, asked.routine)
            const known = new Set(threads.map(thread => thread.id))
            // A hub older than the filter sends every thread: it is filtered here.
            const fresh = threadsIn(page.threads, asked).filter(thread => !known.has(thread.id))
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
    }, [agentId, olderLeft, oldest, threads, filtered, key, cursor, heldSince])

    const firstPageDue = readsHub && pages.cursor === undefined && !pages.failed
    // A failure of the place left behind does not hold back the first page of the one picked.
    useEffect(() => {
        failedAt.current = 0
    }, [key])
    useEffect(() => {
        if (firstPageDue && !loadingOlder) void loadOlder()
    }, [firstPageDue, loadingOlder, loadOlder])

    return useMemo(() => ({ threads, olderLeft, loadingOlder, loadOlder, settled: !firstPageDue }), [threads, olderLeft, loadingOlder, loadOlder, firstPageDue])
}
