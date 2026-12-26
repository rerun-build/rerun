'use client'

import { COWORKER_DOCK_FOREMAN_ID, type CoworkerDockCoworker, type CoworkerDockState } from '@rerun/contracts'
import { buddyMoodOfStatus } from '@rerun/ui/iso-grid'
import { useTranslations } from 'next-intl'
import { useEffect, useMemo, useRef } from 'react'
import { useClientValue } from '@rerun/ui/primitives'

import { useForemanName } from '@/hooks/useForemanName'
import { useInboxItems, type InboxItem } from '@/hooks/useInboxItems'
import { useCountedUnseenRuns } from '@/hooks/useUnseenGroups'
import { useWorkspaceAccess } from '@/hooks/useWorkspaceAccess'
import { desktopShell } from '@/lib/desktop-shell/client'
import { dockActivityOf, foremanDockActivityOf, foremanDockEntry } from '@/lib/desktop-shell/coworker-dock'
import { dockNotesOf } from '@/lib/desktop-shell/coworker-dock-notes'
import { inboxCount } from '@/lib/notifications/inbox-count'
import { markInboxItemRead, openForemanConversation, openFromNumber, openInboxItem } from '@/lib/notifications/open-inbox-item'
import { sidebarSections } from '@/lib/workspace-view'
import { useBoardStore } from '@/stores/board.store'
import { useBuilderDialogsStore } from '@/stores/builder-dialogs.store'
import { useCoworkerPreviewsStore } from '@/stores/coworker-previews.store'
import { useForemanStore } from '@/stores/foreman.store'
import { useForemanVisible } from '@/components/foreman/useForemanVisible'
import { useSession } from '@/supabase/session/SessionProvider'

const hasDock = () => desktopShell('coworkerDock') !== null

// A question or an approval first, then the last run that finished.
function mostUrgent(items: readonly InboxItem[], agentId: string): InboxItem | undefined {
    const own = items.filter(item => item.agentId === agentId)
    return own.find(item => item.status !== 'done') ?? own.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))[0]
}

function Publisher() {
    const agents = useBoardStore(s => s.agents)
    const spaces = useBoardStore(s => s.spaces)
    // The same items, and the same rule, as the badge of the app icon.
    const onEngine = useForemanStore(s => s.surface === 'engine')
    const { items } = useInboxItems()
    const { needsMachineReason } = useWorkspaceAccess()
    const { workspace } = useSession()
    const foremanVisible = useForemanVisible()
    const foremanFeed = useForemanStore(s => s.dock)
    const foremanActivity = useForemanStore(s => s.activity)
    const foremanName = useTranslations('workspaceView.foreman')('name', useForemanName())
    const previews = useCoworkerPreviewsStore(s => s.byAgent)
    const tLine = useTranslations('workspaceView')

    const coworkers = useMemo<CoworkerDockCoworker[]>(() => {
        const pending = new Map<string, number>()
        if (onEngine) for (const item of items) pending.set(item.agentId, (pending.get(item.agentId) ?? 0) + inboxCount([item]))
        return sidebarSections(agents, spaces)
            .flatMap(section => section.members)
            .map(agent => {
                const preview = previews[agent.id]
                const activity = dockActivityOf({ status: agent.status, paused: !!agent.disabledAt, description: agent.description, latest: preview ? { title: preview.title, updatedAt: preview.updatedAt } : null }, tLine)
                return { id: agent.id, name: agent.name, mood: buddyMoodOfStatus(agent.status, !!agent.disabledAt), pending: pending.get(agent.id) ?? 0, ...(agent.look && { look: agent.look }), ...activity }
            })
    }, [agents, spaces, items, onEngine, previews, tLine])

    const foreman = useMemo(() => {
        if (!foremanVisible) return null
        const entry = foremanDockEntry({ feed: foremanFeed, activity: foremanActivity, name: foremanName })
        return { ...entry, ...foremanDockActivityOf(entry, tLine) }
    }, [foremanVisible, foremanFeed, foremanActivity, foremanName, tLine])

    // The shell that predates the notes would drop them anyway.
    const withNotes = desktopShell('coworkerDockNotes') !== null
    // A workspace without coworkers (a new account in onboarding) has no dock to show.
    const workspaceKey = workspace ? String(workspace.id) : undefined
    const state = useMemo<CoworkerDockState>(() => {
        if (coworkers.length === 0) return null
        const shown = { coworkers: foreman ? [foreman, ...coworkers] : coworkers, createBlockedReason: needsMachineReason, workspaceKey }
        return withNotes ? { ...shown, notes: onEngine ? dockNotesOf(items) : [] } : shown
    }, [coworkers, foreman, needsMachineReason, workspaceKey, withNotes, onEngine, items])
    const published = useRef('')
    useEffect(() => {
        const key = JSON.stringify(state)
        if (key === published.current) return
        published.current = key
        desktopShell('coworkerDock')?.coworkerDock?.publish(state)
    }, [state])

    useEffect(
        () => () => {
            published.current = ''
            desktopShell('coworkerDock')?.coworkerDock?.publish(null)
        },
        []
    )

    const itemsRef = useRef(items)
    useEffect(() => {
        itemsRef.current = items
    }, [items])
    const unseenRuns = useCountedUnseenRuns()
    const unseenRunsRef = useRef(unseenRuns)
    useEffect(() => {
        unseenRunsRef.current = unseenRuns
    }, [unseenRuns])
    useEffect(() => {
        const dock = desktopShell('coworkerDock')?.coworkerDock
        if (!dock) return
        const stopOpen = dock.onOpen(agentId => {
            // Like the Chief of Staff's tile of the sidebar: the conversation on screen stays, with the question the dock counts.
            if (agentId === COWORKER_DOCK_FOREMAN_ID) return useForemanStore.getState().openInCenter()
            const item = mostUrgent(itemsRef.current, agentId)
            if (item && item.status !== 'done') return openInboxItem(item)
            // A finished run: the newest the coworker's number counts, as its tile of the sidebar opens it.
            const board = useBoardStore.getState()
            if (item) board.focusAgentOnBoard(agentId, 'chat')
            else board.openAgentChat(agentId)
            const newest = openFromNumber(agentId, unseenRunsRef.current, () => board.showAgentGeneral(agentId))
            if (newest) board.setPendingOpenSession({ agentId, sessionId: newest.session_id, title: newest.title, runId: null })
        })
        const stopCreate = dock.onCreate(() => useBuilderDialogsStore.getState().openNewAgent())
        const itemOf = (noteId: string) => itemsRef.current.find(item => item.id === noteId)
        const stopOpenNote = dock.onOpenNote?.(noteId => {
            const item = itemOf(noteId)
            if (item) openInboxItem(item)
        })
        const stopMarkRead = dock.onMarkRead?.(noteId => {
            const item = itemOf(noteId)
            if (item) markInboxItemRead(item)
        })
        // The conversation a coworker's card of the dock showed, as a note of the inbox opens its own.
        const stopOpenChat = dock.onOpenChat?.((agentId, sessionId) => {
            if (agentId === COWORKER_DOCK_FOREMAN_ID) return openForemanConversation(sessionId)
            const board = useBoardStore.getState()
            board.focusAgentOnBoard(agentId, 'chat')
            board.setPendingOpenSession({ agentId, sessionId, runId: null })
        })
        return () => {
            stopOpen()
            stopCreate()
            stopOpenNote?.()
            stopMarkRead?.()
            stopOpenChat?.()
        }
    }, [])

    return null
}

/** Tells the desktop app's coworker dock who is in this workspace, what each coworker is doing and what it has for the person; opens what the dock asks for. */
export function CoworkerDockPublisher() {
    return useClientValue(hasDock, false) ? <Publisher /> : null
}
