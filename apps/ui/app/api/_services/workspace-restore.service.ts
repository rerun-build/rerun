import { requestWorkspaceWake } from '@rerun/cloud/engines'
import type { RestoreStage } from '@rerun/contracts'

import { restoreStageOf } from '@/lib/archive/restore-stage'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { findWorkspaceEngine } from './workspace-engine.service'

/** Where the return of a workspace's machine stands, null once it is there. Read for a person looking at
 * their workspace: asleep, it wakes. */
export async function readRestoreStage(workspaceId: number): Promise<RestoreStage | null> {
    const supabase = createServiceRoleClient()
    const { data: workspace } = await selectMaybeSingle(supabase, 'workspaces', ['boxes_archived_at', 'asleep_at'] as const, { id: workspaceId })
    if (!workspace?.boxes_archived_at && !workspace?.asleep_at) return null
    if (workspace?.asleep_at) await requestWorkspaceWake(workspaceId)

    const [{ data: archives }, engine] = await Promise.all([
        selectMany(supabase, 'workspace_archives', ['status', 'error_message'] as const, { workspace_id: workspaceId }, { column: 'created_at', ascending: false }, 1),
        findWorkspaceEngine(workspaceId),
    ])
    return restoreStageOf(archives?.[0] ?? null, !!engine)
}
