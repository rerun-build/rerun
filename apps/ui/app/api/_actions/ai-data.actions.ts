'use server'

import { readWorkspaceRegion, type RegionPlace } from '@rerun/cloud/engines'
import { aiDataSchema, type AiDataSettings, type CoworkersOffRegion } from '@rerun/contracts'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { requirePermission } from '@/app/api/_auth/permissions'
import { assertWorkspaceKeysReach, coworkersOffRegion, writeWorkspaceAiData } from '@/app/api/_services/ai-data.service'
import { failure, failureOf, type ActionFailure } from '@/lib/i18n/action-error'
import { workspaceAiDataOf } from '@/lib/workspace/ai-data.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// `machine` is where the workspace's machine stands; a self-hosted install has no region to show.
export type WorkspaceAiDataView = { settings: AiDataSettings; lockedBy: string | null; machine: RegionPlace | null }

// The Privacy page: where the machine stands, what the workspace runs with, and who decides it. Every
// member reads it; a role with the workspace settings changes it.
export async function loadAiDataAction(): Promise<{ ok: true; view: WorkspaceAiDataView } | ActionFailure> {
    try {
        const { workspace } = await requireWorkspaceContext()
        const [{ settings, lockedBy }, machine] = await Promise.all([workspaceAiDataOf(workspace.id), machinePlace(workspace.id)])
        return { ok: true, view: { settings, lockedBy, machine } }
    } catch (err) {
        return failureOf(err)
    }
}

// Read apart from the session, which does not carry the region: a place that cannot be read is not shown.
async function machinePlace(workspaceId: number): Promise<RegionPlace | null> {
    try {
        const { data } = await selectMaybeSingle(createServiceRoleClient(), 'workspaces', ['region'] as const, { id: workspaceId })
        return await readWorkspaceRegion(workspaceId, data?.region ?? null)
    } catch (err) {
        console.warn('[privacy] the place of the machine could not be read', err)
        return null
    }
}

// The coworkers a region would leave without their model. Read apart: it asks the machine and
// OpenRouter, which the page does not wait for.
export async function loadOffRegionAction(): Promise<CoworkersOffRegion> {
    try {
        const { workspace } = await requireWorkspaceContext()
        return await coworkersOffRegion(workspace.id)
    } catch {
        return {}
    }
}

export async function saveAiDataAction(input: AiDataSettings): Promise<{ ok: true } | ActionFailure> {
    try {
        const { workspace } = await requirePermission('workspace.settings', 'adminOnlySettings')
        const settings = aiDataSchema.parse(input)
        const current = await workspaceAiDataOf(workspace.id)
        if (current.lockedBy) return failure('aiDataSetByOrganization')
        if (settings.region !== current.settings.region) await assertWorkspaceKeysReach(workspace.id, settings.region)
        await writeWorkspaceAiData(workspace.id, settings)
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}
