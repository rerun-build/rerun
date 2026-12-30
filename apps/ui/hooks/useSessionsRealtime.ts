'use client'

import { useMemo } from 'react'

import type { SessionStatus } from '@/lib/board/types'
import { useBoardStore } from '@/stores/board.store'
import { useCoworkerPreviewsStore } from '@/stores/coworker-previews.store'
import { useWorkspaceConversationsStore } from '@/stores/workspace-conversations.store'
import { useRealtimeSubscription } from '@/supabase/useRealtimeSubscription'

// The sessions of the coworkers this tab shows, named to Realtime: without a filter, every write to
// `sessions` in every workspace is checked against this tab's access before being thrown away.
export function useSessionsRealtime(enabled: boolean) {
    const _onSessionInsert = useBoardStore(s => s._onSessionInsert)
    const _onSessionUpdate = useBoardStore(s => s._onSessionUpdate)
    const _onSessionDelete = useBoardStore(s => s._onSessionDelete)
    const boardAgentIds = useBoardStore(s => s.agents.map(agent => agent.id).join(','))
    const previewAgentIds = useCoworkerPreviewsStore(s => s.agentIds)
    // The channel opens once the previews are read, so the list it names does not change under it.
    const previewsLoaded = useCoworkerPreviewsStore(s => s.loaded)
    const agentIds = useMemo(() => [...new Set([...(boardAgentIds ? boardAgentIds.split(',') : []), ...previewAgentIds])], [boardAgentIds, previewAgentIds])

    useRealtimeSubscription('sessions', {
        channelId: `sessions-status`,
        enabled: enabled && previewsLoaded && agentIds.length > 0,
        filter: { column: 'agent_id', in: agentIds },
        onResync: () => {
            void useBoardStore.getState().reconcileSessions()
            void useCoworkerPreviewsStore.getState().reload()
            void useWorkspaceConversationsStore.getState().reload()
        },
        onInsert: row => {
            useCoworkerPreviewsStore.getState().applySession(row)
            useWorkspaceConversationsStore.getState().applySession(row)
            _onSessionInsert({
                id: row.id,
                agentId: row.agent_id,
                originAgentId: row.origin_agent_id,
                status: (row.status as SessionStatus) || 'idle',
                limitResumesAt: row.limit_resumes_at ?? null,
            })
        },
        onUpdate: row => {
            useCoworkerPreviewsStore.getState().applySession(row)
            useWorkspaceConversationsStore.getState().applySession(row)
            _onSessionUpdate({
                id: row.id,
                agentId: row.agent_id,
                originAgentId: row.origin_agent_id,
                status: (row.status as SessionStatus) || 'idle',
                limitResumesAt: row.limit_resumes_at ?? null,
            })
        },
        onDelete: row => {
            if (!row.id) return
            _onSessionDelete(row.id)
            useWorkspaceConversationsStore.getState().forget(row.id)
        },
    })
}
