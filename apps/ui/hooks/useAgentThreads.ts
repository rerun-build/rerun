'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { listAgentThreadsAction } from '@/app/api/_actions/session.actions'
import type { ThreadPage, ThreadRow } from '@/app/api/_services/conversation.service'
import type { Database } from '@/app/api/database.types'
import { useBoardStore } from '@/stores/board.store'

// Several rows of the same coworker change within a second when a run ends: one read covers them.
const REFRESH_DEBOUNCE_MS = 500

type SessionRow = Database['public']['Tables']['sessions']['Row']

export type ThreadFeed = {
    threads: ThreadRow[]
    olderLeft: boolean
    loadingOlder: boolean
    olderFailed: boolean
    loadOlder: () => Promise<void>
    retryOlder: () => void
}

// The newest page read again, over what General holds: the page stands for its own stretch of time
// (a thread archived meanwhile leaves it), the older pages read by scrolling stay below it.
export function withNewestPage(held: readonly ThreadRow[], page: ThreadPage): ThreadRow[] {
    if (!page.before) return page.threads
    const edge = new Date(page.before).getTime()
    const fresh = new Set(page.threads.map(thread => thread.id))
    return [...page.threads, ...held.filter(thread => !fresh.has(thread.id) && new Date(thread.createdAt).getTime() < edge)]
}

// An older page, below what General holds, never twice.
function withOlderPage(held: readonly ThreadRow[], page: ThreadPage): ThreadRow[] {
    const known = new Set(held.map(thread => thread.id))
    return [...held, ...page.threads.filter(thread => !known.has(thread.id))]
}

/**
 * The threads General hangs under its messages, a page at a time from the newest, like its turns.
 * `refresh` reads the newest page again, debounced: the panel calls it from the one realtime channel
 * it already holds on the coworker's sessions (a new thread, a title, an outcome), and `patch` puts
 * the change of a thread read further back on screen without reading its page again. What runs right
 * now comes from the board's live statuses, like the dots of the tabs.
 */
export function useAgentThreads(agentId: string): { feed: ThreadFeed; refresh: () => void; patch: (row: SessionRow) => void } {
    const [rows, setRows] = useState<ThreadRow[]>([])
    // The `before` of the oldest page read; null once General has read back to its first thread.
    const [cursor, setCursor] = useState<string | null>(null)
    const [loadingOlder, setLoadingOlder] = useState(false)
    const [olderFailed, setOlderFailed] = useState(false)
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const loadingRef = useRef(false)
    const readBack = useRef(false)
    const agentRef = useRef(agentId)
    const rowsRef = useRef(rows)
    useEffect(() => {
        rowsRef.current = rows
    }, [rows])

    const takeNewest = useCallback((asked: string, page: ThreadPage | null) => {
        if (!page || asked !== agentRef.current) return
        setRows(held => withNewestPage(held, page))
        if (!page.before) readBack.current = false
        if (!readBack.current) setCursor(page.before)
    }, [])

    // A read the network drops (a laptop waking up before its connection) is taken again at the
    // next realtime event or resync; the rows in hand stay until then.
    const refresh = useCallback(() => {
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(() => {
            timer.current = null
            void listAgentThreadsAction(agentId)
                .then(page => takeNewest(agentId, page))
                .catch(() => {})
        }, REFRESH_DEBOUNCE_MS)
    }, [agentId, takeNewest])

    useEffect(() => {
        agentRef.current = agentId
        readBack.current = false
        setRows([])
        setCursor(null)
        setOlderFailed(false)
        void listAgentThreadsAction(agentId)
            .then(page => takeNewest(agentId, page))
            .catch(() => {})
        return () => {
            if (timer.current) clearTimeout(timer.current)
        }
    }, [agentId, takeNewest])

    const loadOlder = useCallback(async () => {
        if (!cursor || loadingRef.current) return
        const asked = agentId
        loadingRef.current = true
        setLoadingOlder(true)
        setOlderFailed(false)
        try {
            const page = await listAgentThreadsAction(agentId, cursor).catch(() => null)
            if (asked !== agentRef.current) return
            if (!page) {
                setOlderFailed(true)
                return
            }
            readBack.current = true
            const known = new Set(rowsRef.current.map(thread => thread.id))
            // A page with nothing new (threads opened at the very same instant fill it) ends the read.
            setCursor(page.threads.some(thread => !known.has(thread.id)) ? page.before : null)
            setRows(held => withOlderPage(held, page))
        } finally {
            loadingRef.current = false
            setLoadingOlder(false)
        }
    }, [agentId, cursor])

    const retryOlder = useCallback(() => setOlderFailed(false), [])

    const patch = useCallback((row: SessionRow) => {
        setRows(held => {
            if (!held.some(thread => thread.id === row.id)) return held
            if (row.archived_at) return held.filter(thread => thread.id !== row.id)
            return held.map(thread => (thread.id === row.id ? { ...thread, title: row.title, status: row.status, outcome: row.outcome, automationName: row.automation_name, firstMessage: row.first_message, updatedAt: row.updated_at } : thread))
        })
    }, [])

    const sessions = useBoardStore(s => s.sessions)
    const statusById = useMemo(() => new Map(sessions.map(session => [session.id, session.status])), [sessions])

    const threads = useMemo(() => rows.map(row => ({ ...row, status: statusById.get(row.id) ?? row.status })), [rows, statusById])
    const olderLeft = cursor !== null
    const feed = useMemo(() => ({ threads, olderLeft, loadingOlder, olderFailed, loadOlder, retryOlder }), [threads, olderLeft, loadingOlder, olderFailed, loadOlder, retryOlder])
    return { feed, refresh, patch }
}
