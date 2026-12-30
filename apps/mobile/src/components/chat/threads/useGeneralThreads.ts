import { withNewestPage, type Conversation } from '@rerun/contracts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { Caller } from '@/api/client'
import { fetchGeneralThreads } from '@/api/chat'

import { generalThreadsOf, threadsIn, withOlderThreads, type ThreadFilter, type ThreadItem } from './general-threads'

export type GeneralThreadFeed = { threads: ThreadItem[]; olderLeft: boolean; loadingOlder: boolean; loadOlder: () => Promise<void> }

// `settled`: false while the first page of the place picked is on its way. `forget`: a thread archived
// or deleted from here, gone from the pages read. `settle`: threads set aside from here (marked read),
// idle in the pages read: only the newest one is read again when the list changes. `setUnseen`: a thread
// opened or marked unread from here, in the pages read for the same reason.
export type FilteredThreadFeed = GeneralThreadFeed & { settled: boolean; forget: (id: string) => void; settle: (ids: ReadonlySet<string>) => void; setUnseen: (id: string, unseen: boolean) => void }

// The pages read from the hub for one filter, by its key. `cursor`: the `before` of the next page, null
// at the first thread, undefined until a page has been read. `readBack`: a page past the newest was
// read, so reading the newest one again leaves the cursor where scrolling took it.
type Pages = { key: string; threads: ThreadItem[]; cursor: string | null | undefined; failed: boolean; readBack: boolean }

const unread = (key: string): Pages => ({ key, threads: [], cursor: undefined, failed: false, readBack: false })

const NO_FILTER: ThreadFilter = {}

const byNewest = (a: ThreadItem, b: ThreadItem) => b.createdAt.localeCompare(a.createdAt)

// A page that could not be read is asked again only after this long, at the next scroll.
const RETRY_MS = 5_000

/**
 * The threads General hangs between its messages, a page at a time from the newest, as on the web.
 * The list of conversations the screen holds and follows live has the latest updated page of them:
 * when that is all of them (`complete`), General takes them from there. Otherwise the hub reads them a
 * page at a time by the time they were opened, from the newest, and what the list knows of a thread
 * (a status, a title, one just opened) stays over it.
 *
 * With a `filter`, only the threads one origin started, the runs of one routine, or the threads of one
 * folder: `filedIn` says where the list's own threads are filed.
 */
export function useGeneralThreads(caller: Caller | null, agentId: string, conversations: readonly Conversation[], complete: boolean, filter: ThreadFilter = NO_FILTER, filedIn?: ReadonlyMap<string, string>): FilteredThreadFeed {
    const listed = useMemo(() => generalThreadsOf(conversations).map(thread => (filedIn ? { ...thread, folderId: filedIn.get(thread.id) ?? null } : thread)), [conversations, filedIn])
    // The filter is read through its key: an object in the deps would read the hub on every render.
    const key = JSON.stringify(filter)
    const readsHub = !complete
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

    // The hub's pages stand for their stretch of time, down to the oldest thread they hold; the list's
    // threads of that stretch go over them.
    const edge = pages.cursor === undefined ? undefined : pages.cursor === null ? null : (pages.threads.at(-1)?.createdAt ?? null)
    const threads = useMemo(() => {
        const live = threadsIn(listed, JSON.parse(key) as ThreadFilter)
        // Until the hub's first page is in, the list's own threads hold the place.
        if (!readsHub || edge === undefined) return live
        return withOlderThreads(edge === null ? live : live.filter(thread => thread.createdAt >= edge), pages.threads).sort(byNewest)
    }, [listed, key, readsHub, edge, pages.threads])
    const olderLeft = readsHub && pages.cursor !== null
    const cursor = pages.cursor

    const loadOlder = useCallback(async () => {
        const caller = callerRef.current
        const before = cursor ?? undefined
        if (!caller || !olderLeft || loading.current || Date.now() - failedAt.current < RETRY_MS) return
        loading.current = true
        setLoadingOlder(true)
        const keep = (update: (current: Pages) => Pages) => setRead(current => (keyRef.current === key ? update(current.key === key ? current : unread(key)) : current))
        const asked = JSON.parse(key) as ThreadFilter
        try {
            const page = await fetchGeneralThreads(caller, agentId, before, asked)
            // A hub older than the filter sends every thread: it is filtered here.
            const fresh = threadsIn(page.threads, asked)
            // A page that does not move back (threads opened at the very same instant fill it) ends the read.
            const next = page.before === before ? null : page.before
            keep(current => ({ ...current, threads: withOlderThreads(current.threads, fresh), cursor: next, failed: false, readBack: current.readBack || before !== undefined }))
        } catch {
            failedAt.current = Date.now()
            keep(current => ({ ...current, failed: true }))
        } finally {
            loading.current = false
            setLoadingOlder(false)
        }
    }, [agentId, olderLeft, key, cursor])

    // The list read again (a thread opened, answered, archived): the hub's newest page is read again
    // too, so a thread it no longer holds leaves and every status is the one of now.
    const newestRead = pages.cursor !== undefined
    const seenList = useRef(conversations)
    useEffect(() => {
        if (seenList.current === conversations) return
        seenList.current = conversations
        const caller = callerRef.current
        if (!readsHub || !newestRead || !caller || loading.current) return
        loading.current = true
        const asked = JSON.parse(key) as ThreadFilter
        fetchGeneralThreads(caller, agentId, undefined, asked)
            .then(page => {
                const fresh = threadsIn(page.threads, asked)
                setRead(current => {
                    if (keyRef.current !== key || current.key !== key) return current
                    const readBack = current.readBack && page.before !== null
                    return { ...current, threads: withNewestPage(current.threads, { threads: fresh, before: page.before }), cursor: readBack ? current.cursor : page.before, readBack }
                })
            })
            .catch(() => {})
            .finally(() => {
                loading.current = false
            })
    }, [conversations, readsHub, newestRead, agentId, key])

    const forget = useCallback((id: string) => setRead(current => ({ ...current, threads: current.threads.filter(thread => thread.id !== id) })), [])
    const settle = useCallback((ids: ReadonlySet<string>) => setRead(current => ({ ...current, threads: current.threads.map(thread => (ids.has(thread.id) ? { ...thread, status: 'idle' } : thread)) })), [])

    const setUnseen = useCallback((id: string, unseen: boolean) => setRead(current => ({ ...current, threads: current.threads.map(thread => (thread.id === id ? { ...thread, unseen } : thread)) })), [])

    const firstPageDue = readsHub && pages.cursor === undefined && !pages.failed
    // A failure of the place left behind does not hold back the first page of the one picked.
    useEffect(() => {
        failedAt.current = 0
    }, [key])
    useEffect(() => {
        if (firstPageDue && !loadingOlder) void loadOlder()
    }, [firstPageDue, loadingOlder, loadOlder])

    return useMemo(() => ({ threads, olderLeft, loadingOlder, loadOlder, settled: !firstPageDue, forget, settle, setUnseen }), [threads, olderLeft, loadingOlder, loadOlder, firstPageDue, forget, settle, setUnseen])
}
