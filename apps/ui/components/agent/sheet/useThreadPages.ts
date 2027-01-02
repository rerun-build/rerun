'use client'

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

import type { SessionHistoryEntry } from '@rerun/contracts'
import { isRefusal } from '@/hooks/useActionRead'
import { useLoadMoreOnScroll } from '@/hooks/useLoadMoreOnScroll'
import { useConversationGone } from '@/lib/chat/conversation-gone'
import type { HistoryOptions, SessionHistoryFilter } from '@/lib/chat/history-filter'
import { readFromHub } from '@/lib/reads/read-from-hub'

import { changeKeptThreads, dropKeptThreads, keepPage, keptPage, type ChangeEntries } from './kept-threads'

export type ThreadsRequest = { filter: SessionHistoryFilter; options?: HistoryOptions }

// `entries`: null until something can be shown. `fresh`: read since the place opened, where they may first be
// the ones it last held. `error`: why the newest page could not be read.
type Pages = { key: string; entries: SessionHistoryEntry[] | null; before: string | null; fresh: boolean; error: unknown; olderFailed: boolean }

const SEARCH_DEBOUNCE_MS = 250

const requestOf = (key: string) => (JSON.parse(key) as [string, ThreadsRequest])[1]
const placeOf = (request: ThreadsRequest) => JSON.stringify(request)
const threadsOf = (entries: SessionHistoryEntry[]) => entries.filter(entry => entry.kind !== 'general')

function opening(agentId: string, key: string): Pages {
    const request = requestOf(key)
    return { key, entries: request.options?.query ? null : keptPage(agentId, placeOf(request)), before: null, fresh: false, error: null, olderFailed: false }
}

/**
 * The threads of the place the list shows: its newest page, then the older ones a page at a time as
 * the end of the list comes into view (a busy coworker has thousands). A place opened before shows what it
 * last held while its newest page is read again. Another place, or another search, drops whatever the
 * previous one was still bringing.
 */
// `generation`: a change reads the place again from its newest page, as when deleted folders send
// their threads back to it.
export function useThreadPages(agentId: string, request: ThreadsRequest | null, rootRef: RefObject<Element | null>, generation = 0) {
    // The request is read through its key: an object in the deps would read the page again on every render.
    const key = request ? JSON.stringify([agentId, request, generation]) : null
    const [pages, setPages] = useState<Pages | null>(() => (key ? opening(agentId, key) : null))
    const [attempt, setAttempt] = useState(0)
    const [loadingOlder, setLoadingOlder] = useState(false)
    const loadingOlderRef = useRef(false)
    const keyRef = useRef(key)
    const sentinelRef = useRef<HTMLDivElement | null>(null)
    // What changed here while the newest page is on its way: it may have been read before the change.
    const changes = useRef<ChangeEntries[]>([])
    const current = key === null ? null : pages?.key === key ? pages : opening(agentId, key)
    if (current && current !== pages) setPages(current)

    useEffect(() => {
        keyRef.current = key
    }, [key])

    useEffect(() => {
        if (!key) return
        let alive = true
        changes.current = []
        const { filter, options } = requestOf(key)
        const read = () =>
            void readFromHub('threadPage', agentId, { filter, options }).then(
                page => {
                    if (!alive) return
                    const entries = changes.current.reduce((list, change) => change(list), threadsOf(page.entries))
                    changes.current = []
                    if (!options?.query) keepPage(agentId, placeOf({ filter, options }), entries)
                    setPages({ key, entries, before: page.before, fresh: true, error: null, olderFailed: false })
                },
                (error: unknown) => {
                    if (!alive) return
                    const refused = isRefusal(error)
                    if (refused) dropKeptThreads(agentId)
                    // An empty list that could not be read again is not known to be empty any more.
                    setPages(previous => (previous?.key === key ? { ...previous, entries: refused || !previous.entries?.length ? null : previous.entries, error } : previous))
                }
            )
        // A search waits for the typing to pause; a place reads at once.
        const timer = options?.query ? setTimeout(read, SEARCH_DEBOUNCE_MS) : read()
        return () => {
            alive = false
            clearTimeout(timer)
        }
    }, [agentId, key, attempt])

    const before = current?.before ?? null
    const loadOlder = useCallback(async () => {
        if (!key || !before || loadingOlderRef.current) return
        loadingOlderRef.current = true
        setLoadingOlder(true)
        const { filter, options } = requestOf(key)
        try {
            const page = await readFromHub('threadPage', agentId, { filter, before, options })
            if (keyRef.current !== key) return
            setPages(previous => {
                if (previous?.key !== key) return previous
                const held = previous.entries ?? []
                // The thread on the edge of two pages comes back on both.
                const known = new Set(held.map(entry => entry.engineSessionId))
                const older = threadsOf(page.entries).filter(entry => !known.has(entry.engineSessionId))
                return { ...previous, entries: [...held, ...older], before: older.length > 0 ? page.before : null }
            })
        } catch {
            setPages(previous => (previous?.key === key ? { ...previous, olderFailed: true } : previous))
        } finally {
            loadingOlderRef.current = false
            setLoadingOlder(false)
        }
    }, [agentId, key, before])

    useLoadMoreOnScroll({ sentinelRef, rootRef, enabled: !!before && !loadingOlder && !current?.olderFailed, loaded: current?.entries?.length ?? 0, loadMore: loadOlder })

    const keepChange = useCallback(
        (change: ChangeEntries) => {
            changes.current.push(change)
            changeKeptThreads(agentId, change)
        },
        [agentId]
    )
    const update = useCallback(
        (change: ChangeEntries) => {
            keepChange(change)
            setPages(previous => (previous?.entries ? { ...previous, entries: change(previous.entries) } : previous))
        },
        [keepChange]
    )
    useConversationGone(sessionId => update(entries => entries.filter(entry => entry.id !== sessionId)))
    // Archived or deleted from this list: what is on screen hides it on its own, for an Undo to bring it back.
    const forget = useCallback((sessionId: string) => keepChange(entries => entries.filter(entry => entry.id !== sessionId)), [keepChange])
    const retry = useCallback(() => {
        setPages(previous => previous && { ...previous, error: null })
        setAttempt(count => count + 1)
    }, [])
    const retryOlder = useCallback(() => setPages(previous => previous && { ...previous, olderFailed: false }), [])

    return { entries: current?.entries ?? null, error: current?.error ?? null, hasOlder: !!before, loadingOlder, olderFailed: !!current?.olderFailed, complete: !!current?.fresh && !before, sentinelRef, retry, retryOlder, update, forget }
}
