import { requestWorkspaceWake } from '@rerun/cloud/engines'

import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// What a caller hears when it reaches a workspace asleep and cannot be made to wait.
export const WORKSPACE_WAKING = 'Your workspace is getting ready, try again in a minute.'

// Read before the machine is looked for: while its data comes back, a workspace already has one, empty.
export async function isWorkspaceAsleep(workspaceId: number): Promise<boolean> {
    const { data } = await selectMaybeSingle(createServiceRoleClient(), 'workspaces', ['asleep_at'] as const, { id: workspaceId })
    return !!data?.asleep_at
}

// For every door someone or something outside knocks at. Never called by a read of our own jobs, which
// go through all the workspaces: they would all wake.
export async function wakeIfAsleep(workspaceId: number): Promise<boolean> {
    if (!(await isWorkspaceAsleep(workspaceId))) return false
    await requestWorkspaceWake(workspaceId)
    return true
}
