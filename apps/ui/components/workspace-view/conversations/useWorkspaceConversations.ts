'use client'

import { conversationPinOf, conversationState, FOREMAN_AGENT_ID, isScheduledSource, pinnedConversationIds, type CoworkerState } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useMemo } from 'react'
import { toast } from 'sonner'

import { useMarkUnread } from '@/components/agent/sheet/SessionRename'
import { useForemanVisible } from '@/components/foreman/useForemanVisible'
import { useArchiveConversation } from '@/hooks/useArchiveConversation'
import { useDeleteConversation } from '@/hooks/useDeleteConversation'
import { useErrorText } from '@/hooks/useErrorText'
import { useForemanName } from '@/hooks/useForemanName'
import { useForemanRowId } from '@/hooks/useForemanRowId'
import { useCountedUnseenRuns } from '@/hooks/useUnseenGroups'
import { byLastUpdate } from '@/lib/chat/workspace-conversations'
import { showForemanConversation } from '@/lib/notifications/open-inbox-item'
import { useBoardStore } from '@/stores/board.store'
import { useForemanStore } from '@/stores/foreman.store'
import { useUnseenRunsStore } from '@/stores/unseen-runs.store'
import { useWorkspaceConversationsStore } from '@/stores/workspace-conversations.store'
import { useSession } from '@/supabase/session/SessionProvider'

import type { ConversationActions } from './ConversationMenu'

export type WorkspaceConversation = {
    id: string
    // The coworker's id, or the name the app calls the Chief of Staff by.
    agentId: string
    agentName: string
    title: string
    lastMessage: string | null
    general: boolean
    routine: boolean
    state: CoworkerState
    unread: boolean
    open: boolean
    updatedAt: string
}

/** The conversations of every coworker the person reaches, the Chief of Staff's among them, newest first; null while they load. */
export function useWorkspaceConversations(routines: boolean): WorkspaceConversation[] | null {
    const tForeman = useTranslations('workspaceView.foreman')
    const foremanName = tForeman('name', useForemanName())
    const foremanVisible = useForemanVisible()
    const readForemanId = useForemanRowId()
    const foremanId = foremanVisible ? readForemanId : null
    const { user, workspace } = useSession()
    const workspaceId = workspace?.id
    const userId = user?.id
    const agents = useBoardStore(s => s.agents)
    const viewing = useUnseenRunsStore(s => s.viewing)
    const unseenRuns = useCountedUnseenRuns(foremanId ?? null)
    const rows = useWorkspaceConversationsStore(s => s.rows)
    const leaving = useWorkspaceConversationsStore(s => s.leaving)
    const agentIds = agents
        .map(agent => agent.id)
        .sort()
        .join(',')

    useEffect(() => {
        if (!workspaceId || !userId || foremanId === undefined) return
        useWorkspaceConversationsStore.getState().open({ workspaceId, userId, routines, coworkerIds: agentIds ? agentIds.split(',') : [], foreman: foremanId ? { rowId: foremanId, ownerId: userId } : null })
    }, [workspaceId, userId, agentIds, foremanId, routines])
    useEffect(() => () => useWorkspaceConversationsStore.getState().close(), [])

    // A routine's result nobody opened yet and the conversation on screen are listed however far back they sit.
    useEffect(() => {
        if (rows) void useWorkspaceConversationsStore.getState().readMissing([...unseenRuns.map(run => run.session_id), ...Object.keys(viewing)])
    }, [rows, unseenRuns, viewing])

    return useMemo(() => {
        if (!rows) return null
        const names = new Map(agents.map(agent => [agent.id, agent.name]))
        const unseen = new Set(unseenRuns.map(run => run.session_id))
        return [...rows.values()]
            .filter(row => !leaving.has(row.id) && (row.agent_id === foremanId || names.has(row.agent_id)))
            .sort(byLastUpdate)
            .map(row => {
                const foreman = row.agent_id === foremanId
                return {
                    id: row.id,
                    agentId: foreman ? FOREMAN_AGENT_ID : row.agent_id,
                    agentName: foreman ? foremanName : (names.get(row.agent_id) ?? ''),
                    title: row.title,
                    lastMessage: row.last_message,
                    general: row.kind === 'general',
                    routine: isScheduledSource(row.source),
                    state: conversationState(row.status, unseen.has(row.id)),
                    unread: unseen.has(row.id),
                    open: (viewing[row.id] ?? 0) > 0,
                    updatedAt: row.updated_at,
                }
            })
    }, [rows, leaving, agents, unseenRuns, viewing, foremanId, foremanName])
}

export function usePinnedConversationIds(conversations: readonly WorkspaceConversation[] | null): string[] {
    const pins = useWorkspaceConversationsStore(s => s.pins)
    return useMemo(() => pinnedConversationIds(pins ?? [], conversations ?? []), [conversations, pins])
}

/** What the menu of a conversation of the list does, and the confirmation its Delete opens. */
export function useConversationActions(pinnedIds: readonly string[]) {
    const errorText = useErrorText()
    const markUnread = useMarkUnread()
    const archive = useArchiveConversation()
    const deletion = useDeleteConversation()
    const actionsFor = (conversation: WorkspaceConversation): ConversationActions => {
        const pinned = pinnedIds.includes(conversation.id)
        return {
            pinned,
            onTogglePin: async () => {
                const refused = await useWorkspaceConversationsStore.getState().setPinned(conversationPinOf(conversation), !pinned)
                if (refused) toast.error(errorText(refused))
            },
            onMarkUnread: conversation.unread ? undefined : () => void markUnread(conversation.id),
            onArchive: conversation.general ? undefined : () => void archive(conversation.id),
            onDelete: conversation.general ? undefined : () => deletion.ask(conversation.id),
            deleteLockedReason: deletion.lockedReason,
            working: conversation.state === 'working',
        }
    }
    return { actionsFor, dialog: deletion.dialog }
}

/** Opens a conversation of the list on its coworker's chat, beside the list or over it on a phone. */
export function useOpenWorkspaceConversation() {
    return useCallback((conversation: WorkspaceConversation) => {
        const board = useBoardStore.getState()
        if (conversation.agentId === FOREMAN_AGENT_ID) {
            useForemanStore.getState().openInCenter()
            return void showForemanConversation(conversation.id)
        }
        board.focusAgentOnBoard(conversation.agentId, 'chat')
        if (conversation.general) return board.showAgentGeneral(conversation.agentId)
        board.setPendingOpenSession({ agentId: conversation.agentId, sessionId: conversation.id, runId: null, title: conversation.title })
    }, [])
}
