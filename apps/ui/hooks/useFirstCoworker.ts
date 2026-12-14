'use client'

import { useEffect, useState } from 'react'

import { createClient } from '@/supabase/client'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { useRealtimeSubscription } from '@/supabase/useRealtimeSubscription'

/**
 * Whether this workspace has had a coworker yet, read off the getting-started row a database trigger
 * writes the moment the first one is created, wherever it came from (the Chief of Staff, a template,
 * the API). It turns true live, while the board is open.
 */
export function useFirstCoworker(workspaceId: number | undefined): boolean {
    const [read, setRead] = useState<{ workspaceId: number; created: boolean } | null>(null)

    useEffect(() => {
        if (!workspaceId) return
        let cancelled = false
        void selectMaybeSingle(createClient(), 'workspace_getting_started', ['item'] as const, { workspace_id: workspaceId, item: 'first_agent' }).then(({ data }) => {
            if (!cancelled) setRead(current => (current?.workspaceId === workspaceId && current.created ? current : { workspaceId, created: !!data }))
        })
        return () => {
            cancelled = true
        }
    }, [workspaceId])

    useRealtimeSubscription('workspace_getting_started', {
        channelId: `first-coworker-ws-${workspaceId}`,
        filter: workspaceId ? { column: 'workspace_id', value: workspaceId } : undefined,
        enabled: !!workspaceId,
        onInsert: row => {
            if (row.item === 'first_agent' && row.workspace_id === workspaceId) setRead({ workspaceId, created: true })
        },
    })

    return !!read && read.workspaceId === workspaceId && read.created
}
