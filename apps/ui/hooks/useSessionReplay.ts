'use client'

import { setSessionReplay } from '@rerun/analytics/client'
import { useEffect } from 'react'

import { loadSessionReplaysAction } from '@/app/api/_actions/workspace.actions'
import { drawnReplay } from '@/lib/analytics'

// Has the recorder follow the workspace this tab is in, not the one the page was drawn for: a tab pinned
// to another workspace, or a sign-in that went on without a page load, asks for its own answer. Turned off
// by its admins, it stops at once; turned back on in an organization's workspace, it starts again on the
// next page load, which reads the organization's part too.
export function useSessionReplay(workspace: { id: number; organization_id: string | null; session_replays: boolean } | null) {
    const workspaceId = workspace?.id ?? null
    const organizationId = workspace?.organization_id ?? null
    const ownReplays = workspace?.session_replays ?? true

    useEffect(() => {
        const drawn = drawnReplay()
        if (workspaceId === null) {
            // A page drawn signed out has been recording since `/auth`: held until the workspace is known.
            if (drawn.workspaceId === null || !drawn.on) setSessionReplay(false)
            return
        }
        if (!ownReplays) return setSessionReplay(false)
        if (!organizationId) return setSessionReplay(true)
        if (workspaceId === drawn.workspaceId) return setSessionReplay(drawn.on)

        setSessionReplay(false)
        let current = true
        void (async () => {
            // Unanswered, the screen stays unrecorded: the organization may have turned it off.
            const result = await loadSessionReplaysAction().catch(() => null)
            if (current) setSessionReplay(!!result?.ok && result.workspaceId === workspaceId && result.on)
        })()
        return () => {
            current = false
        }
    }, [workspaceId, organizationId, ownReplays])
}
