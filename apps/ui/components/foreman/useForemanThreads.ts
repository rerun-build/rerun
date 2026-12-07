'use client'

import type { Conversation, SessionStatus } from '@rerun/contracts'
import { useEffect, useMemo } from 'react'

import type { SessionHistoryEntry, ThreadRow } from '@/app/api/_services/conversation.service'
import { useForemanThreadsStore } from '@/stores/foreman-threads.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { useRealtimeSubscription } from '@/supabase/useRealtimeSubscription'

type Thread = Conversation & { id: string }

const isThread = (conversation: Conversation): conversation is Thread => conversation.kind === 'thread' && !!conversation.id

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

// `general`: this person's General once they spoke in it, null before.
export type ForemanThreads = { threads: ThreadRow[]; entries: SessionHistoryEntry[]; archived: SessionHistoryEntry[]; sessionIds: ReadonlySet<string>; general: { id: string; status: SessionStatus } | null; refresh: () => void }

const NONE: Conversation[] = []

/**
 * General's threads, the newest first: as branches of General (`threads`) and as rows of the list of
 * every conversation (`entries`, the archived ones apart in `archived`), with the ids of all its
 * conversations, General included (`sessionIds`). Every part of the screen that shows them reads the
 * same list, which `useForemanThreadsSync` keeps: empty while this one does not need it. Only the
 * engine's foreman has threads.
 */
export function useForemanThreads(enabled: boolean): ForemanThreads {
    const conversations = useForemanThreadsStore(state => (enabled ? state.conversations : NONE))
    const refresh = useForemanThreadsStore(state => state.refresh)

    useEffect(() => (enabled ? useForemanThreadsStore.getState().watch() : undefined), [enabled])

    return useMemo(() => {
        const all = conversations.filter(isThread)
        const threads = all.filter(thread => !thread.archivedAt)
        const general = conversations.find(conversation => conversation.kind === 'general' && conversation.id)
        return {
            threads: threads.map(threadRowOf),
            entries: threads.map(historyEntryOf),
            archived: all.filter(thread => thread.archivedAt).map(historyEntryOf),
            sessionIds: new Set(conversations.flatMap(conversation => conversation.id ?? [])),
            general: general?.id ? { id: general.id, status: general.status } : null,
            refresh,
        }
    }, [conversations, refresh])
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
        onDelete: row => {
            if (useForemanThreadsStore.getState().holds(row.id)) refresh()
        },
        onResync: refresh,
    })
}
