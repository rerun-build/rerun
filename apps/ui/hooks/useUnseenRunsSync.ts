'use client'

import { useEffect } from 'react'

import { useUnseenRunsStore } from '@/stores/unseen-runs.store'
import { useRealtimeSubscription } from '@/supabase/useRealtimeSubscription'

// Loads the finished runs this member has not opened yet, and keeps every tab in step: a
// conversation opened in one tab, or answered from the phone, leaves the list everywhere. New runs
// arrive through `useNotificationsRealtime`, which already listens to `notifications`.
export function useUnseenRunsSync(workspaceId: number | undefined, userId: string | undefined) {
    useEffect(() => {
        if (workspaceId && userId) useUnseenRunsStore.getState().hydrate(workspaceId, userId)
    }, [workspaceId, userId])

    useEffect(() => {
        const onFocus = () => useUnseenRunsStore.getState().refreshOnFocus()
        window.addEventListener('focus', onFocus)
        return () => window.removeEventListener('focus', onFocus)
    }, [])

    // A read recorded in another tab or on the phone; this tab's own already left the list.
    const onRead = (read: { session_id: string; seen_at: string }) => {
        if (!useUnseenRunsStore.getState().recordedHere(read)) void useUnseenRunsStore.getState().refresh()
    }
    useRealtimeSubscription('session_reads', {
        channelId: `session-reads-${userId}`,
        filter: userId ? { column: 'user_id', value: userId } : undefined,
        enabled: !!userId && !!workspaceId,
        onInsert: onRead,
        onUpdate: onRead,
        onResync: () => useUnseenRunsStore.getState().refreshSoon(),
    })
}
