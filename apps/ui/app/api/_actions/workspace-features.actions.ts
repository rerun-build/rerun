'use server'

import { FULL_ACCESS, type WorkspaceFeatures } from '@rerun/contracts'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { workspaceFeaturesOf } from '@/lib/workspace/features.server'

export async function loadWorkspaceFeaturesAction(): Promise<WorkspaceFeatures> {
    const ctx = await requireWorkspaceContext()
    return ctx.organizationStaff ? FULL_ACCESS : workspaceFeaturesOf(ctx.workspace.id)
}
