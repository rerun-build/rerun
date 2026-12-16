import 'server-only'

import { sessionReplaysOf } from '@rerun/contracts'
import { cache } from 'react'

import { getServerSession } from '@/supabase/session/getServerSession'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// Whether the session's workspace has its screen recorded: only an organization turns it off, for one of
// its workspaces. Signed out or in a workspace of Rerun's own, it is on without a read. The workspace is
// the one a call of the browser names (its tab's), or the one a page load opens. Read with the service
// role: `organization_settings` is the organization's, not its members'. A failed read records nothing
// rather than a screen the organization may have turned off.
export const sessionReplays = cache(async (): Promise<{ workspaceId: number | null; on: boolean }> => {
    const { workspace } = await getServerSession()
    if (!workspace) return { workspaceId: null, on: true }
    if (!workspace.organization_id) return { workspaceId: workspace.id, on: true }
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'workspaces', ['organization_settings'] as const, { id: workspace.id })
    if (error) {
        console.error('[replays] organization_settings read failed', { workspaceId: workspace.id, error: error.message })
        return { workspaceId: workspace.id, on: false }
    }
    return { workspaceId: workspace.id, on: sessionReplaysOf(data?.organization_settings) }
})
