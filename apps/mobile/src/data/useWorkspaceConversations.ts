import { CONVERSATION_LIST_MAX, realtimeInFilters, withConversationPin, type Conversation } from '@rerun/contracts'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'

import { ApiError, type Caller } from '@/api/client'
import { fetchWorkspaceConversations, setConversationPin } from '@/api/conversations-list'
import { useAuth } from '@/auth/AuthProvider'
import { putHub, useHub } from '@/data/hub-store'
import { cachedWorkspaceConversations, type WorkspaceConversationsRead } from '@/data/local-cache'
import { useBurstReload, useLiveReload } from '@/data/useLiveReload'
import { digestOf } from '@/lib/digest'

const CONVERSATIONS_PAGE = 50

const NOT_SERVED: WorkspaceConversationsRead = { conversations: [], before: null, limit: 0, served: false }

async function readConversations(caller: Caller, limit: number): Promise<WorkspaceConversationsRead> {
    try {
        return { ...(await fetchWorkspaceConversations(caller, limit)), limit, served: true }
    } catch (error) {
        if (error instanceof ApiError && error.status === 404) return NOT_SERVED
        throw error
    }
}

// `pins`: null on a hub older than them. `unserved`: the hub is older than this list, the Home then lists the coworkers.
type ConversationList = { state: 'off' } | { state: 'loading' } | { state: 'error' } | { state: 'unserved' } | { state: 'ready'; conversations: Conversation[]; pins: string[] | null; loadingOlder: boolean }

export type WorkspaceConversationList = ConversationList & { reload: () => void; loadOlder: () => void; setPinned: (pin: string, pinned: boolean) => Promise<void> }

// The conversations of every coworker of the Home, and the caller's own with the Chief of Staff, read
// again whenever one of them changes. The end of the list asks for more, up to what the hub answers at
// once: past it, the search finds the rest.
// `reader`: the Home and the car each hold a list of their own, as far back as each asked for.
export function useWorkspaceConversations(enabled: boolean, agentIds: readonly string[], reader: 'home' | 'car' = 'home'): WorkspaceConversationList {
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const userId = me?.user.id
    const [limit, setLimit] = useState(CONVERSATIONS_PAGE)
    const persisted = useMemo(() => (workspaceId === undefined ? undefined : cachedWorkspaceConversations(workspaceId)), [workspaceId])
    const on = enabled && !!accessToken && workspaceId !== undefined
    const hubKey = on ? `${reader === 'car' ? 'car-conversations' : 'conversations'}:${workspaceId}` : null
    const { value, failed, reload: readAgain } = useHub(hubKey, () => readConversations({ accessToken: accessToken!, workspaceId: workspaceId! }, limit), { persisted, freshFor: 0, foreground: false })
    const reload = useCallback(() => void readAgain(), [readAgain])
    const reloadSoon = useBurstReload(reload)

    const askedLimit = useRef(limit)
    useEffect(() => {
        if (askedLimit.current === limit) return
        askedLimit.current = limit
        reload()
    }, [limit, reload])

    const channelId = useId()
    const sessionFilters = useMemo(() => realtimeInFilters('agent_id', agentIds), [agentIds])
    const shown = useRef(new Set<string | null>())
    useEffect(() => {
        shown.current = new Set(value?.conversations.map(conversation => conversation.id))
    }, [value])
    useLiveReload(
        on && userId ? `conversations:${workspaceId}:${userId}:${digestOf(sessionFilters.join('|'))}:${channelId}` : null,
        (channel, changed) => {
            for (const filter of sessionFilters) channel.on('postgres_changes', { event: '*', schema: 'public', table: 'sessions', filter }, changed)
            channel
                .on('postgres_changes', { event: '*', schema: 'public', table: 'sessions', filter: `owner_user_id=eq.${userId}` }, changed)
                // A delete only carries the primary key: Realtime sends every one, in every workspace.
                .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'sessions' }, payload => {
                    if (shown.current.has(payload.old.id)) changed()
                })
                .on('postgres_changes', { event: '*', schema: 'public', table: 'session_reads', filter: `user_id=eq.${userId}` }, changed)
        },
        reloadSoon
    )

    const hasOlder = !!value?.before && limit < CONVERSATION_LIST_MAX
    const loadingOlder = !!value?.served && value.limit < limit && !failed
    const loadOlder = useCallback(() => {
        if (!hasOlder || loadingOlder) return
        // The last ask failed: the same stretch is asked for again.
        if (value && value.limit < limit) return reload()
        setLimit(Math.min(CONVERSATION_LIST_MAX, limit + CONVERSATIONS_PAGE))
    }, [hasOlder, loadingOlder, value, limit, reload])

    // The list moves at once; a refusal puts the pins back, and says why to whoever asked.
    const setPinned = async (pin: string, pinned: boolean) => {
        if (!hubKey || !value?.pins || !accessToken || workspaceId === undefined) return
        putHub(hubKey, { ...value, pins: withConversationPin(value.pins, { pin, pinned }) })
        try {
            await setConversationPin({ accessToken, workspaceId }, { pin, pinned })
        } catch (error) {
            putHub(hubKey, value)
            throw error
        } finally {
            reload()
        }
    }

    const list = useMemo((): ConversationList => {
        if (!enabled) return { state: 'off' }
        if (value) return value.served ? { state: 'ready', conversations: value.conversations, pins: value.pins ?? null, loadingOlder } : { state: 'unserved' }
        return { state: failed ? 'error' : 'loading' }
    }, [enabled, value, failed, loadingOlder])
    return { ...list, reload, loadOlder, setPinned }
}
