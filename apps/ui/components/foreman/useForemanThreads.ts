'use client'

import { FOREMAN_AGENT_ID, type Conversation, type SessionStatus, type TimedMessage } from '@rerun/contracts'
import { useEffect, useMemo, useRef } from 'react'

import type { SessionHistoryEntry, ThreadRow } from '@/app/api/_services/conversation.service'
import { useAgentThreads } from '@/hooks/useAgentThreads'
import { useGeneralWindow } from '@/hooks/useGeneralWindow'
import { isThread, useForemanThreadsStore, type Thread } from '@/stores/foreman-threads.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { useRealtimeSubscription } from '@/supabase/useRealtimeSubscription'

// A thread drawn with the parts of a coworker's: nobody else opens a conversation of the foreman, and
// none of them is a routine's run.
function threadRowOf(conversation: Thread): ThreadRow {
    return {
        id: conversation.id,
        title: conversation.title,
        status: conversation.status,
        source: conversation.source,
        createdAt: conversation.createdAt ?? conversation.updatedAt,
        updatedAt: conversation.updatedAt,
        originAgentId: null,
        automationName: null,
        outcome: null,
        firstMessage: conversation.firstMessage ?? null,
    }
}

// The same row as a coworker's list of conversations draws.
function historyEntryOf(conversation: Thread): SessionHistoryEntry {
    return { ...threadRowOf(conversation), agentId: conversation.agentId, engineSessionId: conversation.engineSessionId, originAgentName: null, kind: 'thread', archivedAt: conversation.archivedAt ?? null }
}

// The threads of the list older than those it holds, read as it scrolls.
export type OlderThreads = { olderLeft: boolean; loading: boolean; failed: boolean; loadOlder: () => void; retry: () => void }

// `general`: this person's General once they spoke in it, null before.
export type ForemanThreads = { threads: ThreadRow[]; entries: SessionHistoryEntry[]; archived: SessionHistoryEntry[]; archivedTotal: number; older: OlderThreads; sessionIds: ReadonlySet<string>; general: { id: string; status: SessionStatus } | null; refresh: () => void }

const NONE: Conversation[] = []
const NO_ENTRIES: SessionHistoryEntry[] = []

// The threads a page read earlier may still hold that are gone since: archived (the archived list is
// read with every newest page) or deleted. Hidden where they are shown rather than dropped, so a
// thread restored comes back.
function useHiddenThreadIds(enabled: boolean): ReadonlySet<string> {
    const archived = useForemanThreadsStore(state => (enabled ? state.archived : NO_ENTRIES))
    const gone = useForemanThreadsStore(state => state.gone)
    return useMemo(() => new Set([...gone, ...archived.flatMap(entry => entry.id ?? [])]), [archived, gone])
}

/**
 * General's threads, the latest updated first, a page at a time: as rows (`threads`) and as rows of the
 * list of every conversation (`entries`, the archived ones apart in `archived`), with the ids of all
 * its conversations, General included (`sessionIds`). Every part of the screen that shows them reads
 * the same list, which `useForemanThreadsSync` keeps: empty while this one does not need it. Only the
 * engine's foreman has threads.
 */
export function useForemanThreads(enabled: boolean): ForemanThreads {
    const conversations = useForemanThreadsStore(state => (enabled ? state.conversations : NONE))
    const archived = useForemanThreadsStore(state => (enabled ? state.archived : NO_ENTRIES))
    const archivedTotal = useForemanThreadsStore(state => (enabled ? state.archivedTotal : 0))
    const olderLeft = useForemanThreadsStore(state => enabled && state.olderBefore !== null)
    const loadingOlder = useForemanThreadsStore(state => state.loadingOlder)
    const olderFailed = useForemanThreadsStore(state => state.olderFailed)
    const refresh = useForemanThreadsStore(state => state.refresh)
    const loadOlder = useForemanThreadsStore(state => state.loadOlder)
    const retryOlder = useForemanThreadsStore(state => state.retryOlder)
    const hidden = useHiddenThreadIds(enabled)

    useEffect(() => (enabled ? useForemanThreadsStore.getState().watch() : undefined), [enabled])

    const older = useMemo(() => ({ olderLeft, loading: loadingOlder, failed: olderFailed, loadOlder: () => void loadOlder(), retry: retryOlder }), [olderLeft, loadingOlder, olderFailed, loadOlder, retryOlder])

    return useMemo(() => {
        const threads = conversations.filter(isThread).filter(thread => !thread.archivedAt && !hidden.has(thread.id))
        const general = conversations.find(conversation => conversation.kind === 'general' && conversation.id)
        return {
            threads: threads.map(threadRowOf),
            entries: threads.map(historyEntryOf),
            archived,
            archivedTotal,
            older,
            sessionIds: new Set([...conversations.flatMap(conversation => (conversation.id && !hidden.has(conversation.id) ? [conversation.id] : [])), ...archived.flatMap(entry => entry.id ?? [])]),
            general: general?.id ? { id: general.id, status: general.status } : null,
            refresh,
        }
    }, [conversations, archived, archivedTotal, older, refresh, hidden])
}

// The thread on screen comes with the list however far back it sits: its crumb and its tab name it.
export function useForemanThreadOnScreen(sessionId: string | null) {
    useEffect(() => {
        useForemanThreadsStore.getState().show(sessionId)
    }, [sessionId])
}

type MessageFeed = Parameters<typeof useGeneralWindow>[0]['messageFeed']

/**
 * General's window: its turns and its threads read a page at a time each, as a coworker's General
 * reads them, the threads by the time they were opened and read again each time the list is, on the
 * same realtime channel. In a thread (`onGeneral` false), only its turns.
 */
export function useForemanGeneralWindow(messages: readonly TimedMessage[], messageFeed: MessageFeed, { enabled, onGeneral }: { enabled: boolean; onGeneral: boolean }) {
    const { feed, refresh } = useAgentThreads(FOREMAN_AGENT_ID, enabled)
    const revision = useForemanThreadsStore(state => state.revision)
    const seen = useRef(revision)
    useEffect(() => {
        if (revision === seen.current) return
        // The list's first read comes with this one's own: only the next ones say something moved.
        const first = seen.current === 0
        seen.current = revision
        if (!first) refresh()
    }, [revision, refresh])
    const hidden = useHiddenThreadIds(enabled)
    const threadFeed = useMemo(() => (enabled && onGeneral ? { ...feed, threads: feed.threads.filter(thread => !hidden.has(thread.id)) } : undefined), [enabled, onGeneral, feed, hidden])
    const { edge, windowStart } = useGeneralWindow({ messages, messageFeed, threadFeed })
    return { threads: threadFeed?.threads, edge, windowStart }
}

/**
 * Reads the list while a part of the screen shows it, then again, debounced, on every change of this
 * person's conversations: a thread that opens, starts working, waits on an answer, gets its title or
 * goes. Mounted once per tab: one channel and one read, however many places show the list.
 */
export function useForemanThreadsSync() {
    const { user, workspace } = useSession()
    const watched = useForemanThreadsStore(state => state.watchers > 0)
    const owner = user?.id && workspace?.id ? `${workspace.id}:${user.id}` : null
    const enabled = watched && owner !== null
    const refresh = useForemanThreadsStore(state => state.refresh)

    useEffect(() => {
        if (enabled && owner) useForemanThreadsStore.getState().open(owner)
    }, [enabled, owner])

    useRealtimeSubscription('sessions', {
        channelId: `foreman-conversations-${user?.id ?? 'none'}`,
        enabled,
        filter: { column: 'owner_user_id', value: user?.id ?? '' },
        onInsert: refresh,
        onUpdate: refresh,
        // A DELETE reaches every tab of every workspace, unfiltered and carrying only its id (RER-796).
        onDelete: row => useForemanThreadsStore.getState().forget(row.id),
        onResync: refresh,
    })
}
