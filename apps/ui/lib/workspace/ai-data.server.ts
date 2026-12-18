import { aiHelperRuns, effectiveAiData, readOrganizationAiData, type AiDataSettings, type AiHelper, type AiRegion } from '@rerun/contracts'

import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// No 'server-only': the coworker ideas read it from a Trigger.dev task.

export type WorkspaceAiData = {
    settings: AiDataSettings
    // An organization runs the workspace and keeps its admins from changing this.
    lockedBy: string | null
}

// The model proxy and the content screening read it on every call: kept a moment per process, and
// forgotten here when this process saves it. Another instance sees a change within that moment.
const KEPT_MS = 30_000
const kept = new Map<number, { value: Promise<WorkspaceAiData>; until: number }>()

async function readWorkspaceAiData(workspaceId: number): Promise<WorkspaceAiData> {
    const supabase = createServiceRoleClient()
    // A read that fails throws: falling back to the defaults would send a workspace set on Europe out of it.
    const { data: workspace, error } = await selectMaybeSingle(supabase, 'workspaces', ['ai_data', 'organization_id'] as const, { id: workspaceId })
    if (error) throw new Error(error.message)
    if (!workspace?.organization_id) return { settings: effectiveAiData(workspace?.ai_data, null), lockedBy: null }
    const { data: organization, error: organizationError } = await selectMaybeSingle(supabase, 'organizations', ['ai_data', 'name'] as const, { id: workspace.organization_id })
    if (organizationError) throw new Error(organizationError.message)
    const defaults = readOrganizationAiData(organization?.ai_data)
    return { settings: effectiveAiData(workspace.ai_data, organization?.ai_data), lockedBy: defaults.workspacesMayChange ? null : (organization?.name ?? null) }
}

export function workspaceAiDataOf(workspaceId: number): Promise<WorkspaceAiData> {
    const now = Date.now()
    const known = kept.get(workspaceId)
    if (known && known.until > now) return known.value
    const value = readWorkspaceAiData(workspaceId)
    kept.set(workspaceId, { value, until: now + KEPT_MS })
    value.catch(() => kept.delete(workspaceId))
    return value
}

export function forgetWorkspaceAiData(workspaceId?: number): void {
    if (workspaceId === undefined) kept.clear()
    else kept.delete(workspaceId)
}

export async function workspaceAiRegion(workspaceId: number): Promise<AiRegion> {
    return (await workspaceAiDataOf(workspaceId)).settings.region
}

// Whether the decision model may read this workspace's content for this feature. Settings that cannot
// be read send it nothing.
export async function aiHelperOn(workspaceId: number, helper: AiHelper): Promise<boolean> {
    return workspaceAiDataOf(workspaceId).then(
        ({ settings }) => aiHelperRuns(settings, helper),
        () => false,
    )
}
