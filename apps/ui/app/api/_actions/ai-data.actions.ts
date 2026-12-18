'use server'

import { aiDataSchema, type AiDataSettings } from '@rerun/contracts'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { requirePermission } from '@/app/api/_auth/permissions'
import { assertWorkspaceKeysReach, coworkersOffRegion, writeWorkspaceAiData, type CoworkersOffRegion } from '@/app/api/_services/ai-data.service'
import { failure, failureOf, type ActionFailure } from '@/lib/i18n/action-error'
import { workspaceAiDataOf } from '@/lib/workspace/ai-data.server'

export type WorkspaceAiDataView = { settings: AiDataSettings; lockedBy: string | null }

// The Privacy page: what the workspace runs with, and who decides it. Every member reads it; a role
// with the workspace settings changes it.
export async function loadAiDataAction(): Promise<{ ok: true; view: WorkspaceAiDataView } | ActionFailure> {
    try {
        const { workspace } = await requireWorkspaceContext()
        const { settings, lockedBy } = await workspaceAiDataOf(workspace.id)
        return { ok: true, view: { settings, lockedBy } }
    } catch (err) {
        return failureOf(err)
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
