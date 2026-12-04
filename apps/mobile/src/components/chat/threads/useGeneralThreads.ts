import type { Conversation } from '@rerun/contracts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { fetchGeneralThreads } from '@/api/chat'

import { GENERAL_THREAD_PAGE, generalThreadsOf, withOlderThreads, type ThreadItem } from './general-threads'

type Caller = { accessToken: string; workspaceId: number }

export type GeneralThreadFeed = { threads: ThreadItem[]; olderLeft: boolean; loadingOlder: boolean; loadOlder: () => Promise<void> }

// A page that could not be read is asked again only after this long, at the next scroll.
const RETRY_MS = 5_000

/**
 * The threads General hangs between its messages, a page at a time from the newest, as on the web. The
 * newest come from the list of conversations the screen already holds and follows live; the older ones
 * are read from the hub as the person scrolls up to them.
 */
export function useGeneralThreads(caller: Caller | null, agentId: string, conversations: readonly Conversation[]): GeneralThreadFeed {
    const listed = useMemo(() => generalThreadsOf(conversations), [conversations])
    const newest = useMemo(() => listed.slice(0, GENERAL_THREAD_PAGE), [listed])
    const [older, setOlder] = useState<ThreadItem[]>([])
    // The `before` of the next page once General has read back past the list; null at its first thread.
    const [cursor, setCursor] = useState<string | null | undefined>(undefined)
    const [loadingOlder, setLoadingOlder] = useState(false)
    const loading = useRef(false)
    const failedAt = useRef(0)
    // Read when a page is asked for: a token refreshed meanwhile is not a new list.
    const callerRef = useRef(caller)
    useEffect(() => {
        callerRef.current = caller
    })

    const threads = useMemo(() => withOlderThreads(newest, older), [newest, older])
    const olderLeft = cursor === undefined ? listed.length > GENERAL_THREAD_PAGE : cursor !== null
    const oldest = threads.at(-1)?.createdAt

    const loadOlder = useCallback(async () => {
        const caller = callerRef.current
        if (!caller || !olderLeft || !oldest || loading.current || Date.now() - failedAt.current < RETRY_MS) return
        loading.current = true
        setLoadingOlder(true)
        try {
            const page = await fetchGeneralThreads(caller, agentId, oldest)
            const known = new Set(threads.map(thread => thread.id))
            const fresh = page.threads.filter(thread => !known.has(thread.id))
            setOlder(current => withOlderThreads(current, fresh))
            // A page with nothing new (threads opened at the very same instant fill it) ends the read.
            setCursor(fresh.length > 0 ? page.before : null)
        } catch {
            failedAt.current = Date.now()
        } finally {
            loading.current = false
            setLoadingOlder(false)
        }
    }, [agentId, olderLeft, oldest, threads])

    return useMemo(() => ({ threads, olderLeft, loadingOlder, loadOlder }), [threads, olderLeft, loadingOlder, loadOlder])
}
