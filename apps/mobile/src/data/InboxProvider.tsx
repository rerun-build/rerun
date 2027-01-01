import { bestEffort, realtimeInFilters, type InboxMention, type SystemMessage } from '@rerun/contracts'
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { fetchInbox, fetchInboxMentions, fetchSystemMessages, markInboxRead } from '@/api/inbox'
import { useAuth } from '@/auth/AuthProvider'
import { inboxCount, mentionRowOf, systemRowOf, unseenDoneByAgent, type InboxRowItem } from '@/components/inbox/inbox'
import { cachedInbox } from '@/data/local-cache'
import { useBurstReload, useLiveReload } from '@/data/useLiveReload'
import { reloadWorkspaceAgents, useWorkspaceAgents } from '@/data/useWorkspaceAgents'
import { digestOf } from '@/lib/digest'
import { setBadge } from '@/notifications/push'

// `fresh`: read from the hub since the app opened, not the copy the phone kept from the last visit.
type InboxState = { state: 'loading' } | { state: 'error' } | { state: 'ready'; items: InboxRowItem[]; running: number; fresh: boolean }

type Inbox = InboxState & {
    markRead: (items: InboxRowItem[]) => void
    reload: () => void
}

const InboxContext = createContext<Inbox | null>(null)

// The web's inbox, read once for the home's bell and its sheet, again whenever a session, a
// notification or a read changes in Realtime, and when the app comes back to the foreground.
export function InboxProvider({ children }: { children: ReactNode }) {
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const userId = session?.user.id
    const workspaceId = me?.workspace.id
    const [read, setRead] = useState<{ workspaceId: number; inbox: InboxState } | null>(null)
    // Teammates' mentions, read beside the inbox and never kept on the phone: they wait on someone.
    const [mentions, setMentions] = useState<{ workspaceId: number; list: InboxMention[] } | null>(null)
    // The messages of the team behind the app, read the same way.
    const [systemMessages, setSystemMessages] = useState<{ workspaceId: number; list: SystemMessage[] } | null>(null)
    // Row id → the first read that may show it again: one started after the write landed. A read
    // already on its way when the row was marked would otherwise bring it back.
    const [hidden, setHidden] = useState<Record<string, number>>({})
    const [version, setVersion] = useState(0)
    const latestVersion = useRef(0)

    const reload = useCallback(() => {
        latestVersion.current += 1
        setVersion(latestVersion.current)
    }, [])
    const reloadSoon = useBurstReload(reload)

    useEffect(() => {
        if (!accessToken || !workspaceId) return
        let cancelled = false
        bestEffort(
            fetchInboxMentions({ accessToken, workspaceId }).then(list => !cancelled && setMentions({ workspaceId, list })),
            'mobile.inbox.mentions'
        )
        bestEffort(
            fetchSystemMessages({ accessToken, workspaceId }).then(list => !cancelled && setSystemMessages({ workspaceId, list })),
            'mobile.inbox.system-messages'
        )
        cachedInbox(workspaceId)
            .load(() => fetchInbox({ accessToken, workspaceId }))
            .then(inbox => {
                if (cancelled) return
                setRead({ workspaceId, inbox: { state: 'ready', ...inbox, fresh: true } })
                setHidden(current => Object.fromEntries(Object.entries(current).filter(([, until]) => until > version)))
            })
            .catch(() => {
                if (cancelled) return
                const kept = cachedInbox(workspaceId).read()
                setRead(current => (current?.workspaceId === workspaceId && current.inbox.state === 'ready' ? current : { workspaceId, inbox: kept ? { state: 'ready', ...kept, fresh: false } : { state: 'error' } }))
            })
        return () => {
            cancelled = true
        }
    }, [accessToken, workspaceId, version])

    // The sessions of the workspace's coworkers and the caller's own with the Chief of Staff, named to
    // Realtime: unnamed, every session written in any workspace is checked against this phone's access.
    const agents = useWorkspaceAgents()
    const sessionFilters = useMemo(() => realtimeInFilters('agent_id', agents?.map(agent => agent.id) ?? []), [agents])
    const shownSessions = useRef(new Set<string>())
    useEffect(() => {
        shownSessions.current = new Set(read?.inbox.state === 'ready' ? read.inbox.items.flatMap(item => [item.sessionId, ...item.sessionIds]) : [])
    }, [read])

    useLiveReload(
        workspaceId && userId ? `inbox:${workspaceId}:${userId}:${digestOf(sessionFilters.join('|'))}` : null,
        (channel, changed) => {
            for (const filter of sessionFilters) channel.on('postgres_changes', { event: '*', schema: 'public', table: 'sessions', filter }, changed)
            channel
                .on('postgres_changes', { event: '*', schema: 'public', table: 'sessions', filter: `owner_user_id=eq.${userId}` }, changed)
                // A delete only carries the primary key, so no filter lets one through: Realtime sends
                // every delete of the table, in every workspace, and only one the inbox shows reads again.
                .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'sessions' }, payload => {
                    if (shownSessions.current.has(payload.old.id)) changed()
                })
                // A coworker created while the app is open: the list is read again, and the channel
                // opens again with its sessions named.
                .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'agents', filter: `workspace_id=eq.${workspaceId}` }, () => {
                    if (accessToken && workspaceId) reloadWorkspaceAgents({ accessToken, workspaceId })
                })
                .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `workspace_id=eq.${workspaceId}` }, changed)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'session_reads', filter: `user_id=eq.${userId}` }, changed)
                // The notification settings decide whether a finished run is in the inbox.
                .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'users', filter: `id=eq.${userId}` }, changed)
        },
        reloadSoon
    )

    const write = useCallback(
        (sessionIds: string[], rowIds: string[]) => {
            if (!accessToken || !workspaceId) return
            const hide = (until: number) => setHidden(current => ({ ...current, ...Object.fromEntries(rowIds.map(id => [id, until])) }))
            hide(Number.POSITIVE_INFINITY)
            // The write's own echo (its session_reads rows) comes back through Realtime within the
            // burst: the two make one read.
            markInboxRead({ accessToken, workspaceId }, sessionIds)
                .then(() => hide(latestVersion.current + 1))
                .catch(() => setHidden(current => Object.fromEntries(Object.entries(current).filter(([id]) => !rowIds.includes(id)))))
                .finally(reloadSoon)
        },
        [accessToken, workspaceId, reloadSoon]
    )

    const shown = useMemo<InboxState>(() => {
        const kept = workspaceId && read?.workspaceId !== workspaceId ? cachedInbox(workspaceId).read() : null
        const inbox: InboxState = read && read.workspaceId === workspaceId ? read.inbox : kept ? { state: 'ready', ...kept, fresh: false } : { state: 'loading' }
        const mentioned = mentions && mentions.workspaceId === workspaceId ? mentions.list.map(mentionRowOf) : []
        const system = systemMessages && systemMessages.workspaceId === workspaceId ? systemMessages.list.map(systemRowOf) : []
        return inbox.state === 'ready' ? { ...inbox, items: [...system, ...mentioned, ...inbox.items].filter(item => !(item.id in hidden)) } : inbox
    }, [read, mentions, systemMessages, workspaceId, hidden])

    const markRead = useCallback((items: InboxRowItem[]) => write(items.flatMap(item => item.sessionIds), items.map(item => item.id)), [write])

    // The app icon shows the bell's count, never off the copy kept from the last visit, whatever screen
    // is up: the Home rests frozen under a conversation.
    const unread = shown.state === 'ready' && shown.fresh ? inboxCount(shown.items) : null
    useEffect(() => {
        if (unread !== null) setBadge(unread).catch(() => {})
    }, [unread])

    return <InboxContext value={{ ...shown, markRead, reload }}>{children}</InboxContext>
}

export function useInbox(): Inbox {
    const inbox = use(InboxContext)
    if (!inbox) throw new Error('useInbox outside InboxProvider')
    return inbox
}

const NONE_UNSEEN: ReadonlyMap<string, number> = new Map()

// Each coworker's finished conversations not opened yet, for the « Done N » of its row; none outside the provider.
export function useUnseenDone(): ReadonlyMap<string, number> {
    const inbox = use(InboxContext)
    const items = inbox?.state === 'ready' ? inbox.items : null
    return useMemo(() => (items ? unseenDoneByAgent(items) : NONE_UNSEEN), [items])
}
