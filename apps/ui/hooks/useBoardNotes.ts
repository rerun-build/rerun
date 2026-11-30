'use client'

import { useEffect } from 'react'
import { useBoardNotesStore } from '@/stores/board-notes.store'
import { useRealtimeSubscription } from '@/supabase/useRealtimeSubscription'

export function useBoardNotes(workspaceId: number | undefined) {
    const load = useBoardNotesStore(state => state.load)

    useEffect(() => {
        if (workspaceId) void load(workspaceId)
    }, [workspaceId, load])

    useRealtimeSubscription('board_notes', {
        channelId: `board-notes-ws-${workspaceId}`,
        filter: workspaceId ? { column: 'workspace_id', value: workspaceId } : undefined,
        enabled: !!workspaceId,
        onInsert: row => useBoardNotesStore.getState()._onRemoteUpsert(row),
        onUpdate: row => useBoardNotesStore.getState()._onRemoteUpsert(row),
        onDelete: row => useBoardNotesStore.getState()._onRemoteDelete(row.id),
        onResync: () => {
            if (workspaceId) void load(workspaceId)
        },
    })
}
