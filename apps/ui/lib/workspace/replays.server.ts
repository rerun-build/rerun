import 'server-only'

import { sessionReplaysOf } from '@rerun/contracts'
import { cache } from 'react'

import { getServerSession } from '@/supabase/session/getServerSession'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// Whether the session's workspace has its screen recorded: its admins may turn it off on its Privacy page,
// and an organization for one of its workspaces. Signed out, it is on. The workspace is the one a call of
// the browser names (its tab's), or the one a page load opens. The organization's part is read with the
// service role: `organization_settings` is the organization's, not its members'. A failed read records
// nothing rather than a screen the organization may have turned off.
export const sessionReplays = cache(async (): Promise<{ workspaceId: number | null; on: boolean }> => {
    const { workspace } = await getServerSession()
    if (!workspace) return { workspaceId: null, on: true }
    if (!workspace.session_replays) return { workspaceId: workspace.id, on: false }
    if (!workspace.organization_id) return { workspaceId: workspace.id, on: true }
    try {
        return { workspaceId: workspace.id, on: await organizationRecords(workspace.id) }
    } catch (err) {
        console.error('[replays] organization_settings read failed', { workspaceId: workspace.id, error: err instanceof Error ? err.message : err })
        return { workspaceId: workspace.id, on: false }
    }
})

async function organizationRecords(workspaceId: number): Promise<boolean> {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'workspaces', ['organization_settings'] as const, { id: workspaceId })
    if (error) throw new Error(error.message)
    return sessionReplaysOf(data?.organization_settings)
}

// The organization that turned off the recording of this workspace, which its own switch cannot undo.
export async function replaysTurnedOffBy(workspace: { id: number; organization_id: string | null }): Promise<string | null> {
    if (!workspace.organization_id) return null
    if (await organizationRecords(workspace.id)) return null
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'organizations', ['name'] as const, { id: workspace.organization_id })
    if (error) throw new Error(error.message)
    return data?.name ?? null
}
