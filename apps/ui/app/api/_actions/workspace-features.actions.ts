'use server'

import type { WorkspaceFeatures } from '@rerun/contracts'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { runsOnOrganizationKey } from '@/ee/services/organization-workspace-models.service'
import { staffFeaturesOf, workspaceFeaturesOf } from '@/lib/workspace/features.server'

// What the organization that runs the workspace set for it: what its client may do, and whether its own
// key pays for the models.
export async function loadWorkspaceFeaturesAction(): Promise<{ features: WorkspaceFeatures; modelsOnOrganizationKey: boolean }> {
    const ctx = await requireWorkspaceContext()
    const [features, modelsOnOrganizationKey] = await Promise.all([ctx.organizationStaff ? staffFeaturesOf(ctx.workspace.id) : workspaceFeaturesOf(ctx.workspace.id), runsOnOrganizationKey(ctx.workspace)])
    return { features, modelsOnOrganizationKey }
}
