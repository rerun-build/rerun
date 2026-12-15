'use server'

import { requireWorkspaceId } from '@/app/api/_auth/ownership'
import { workspaceBrand } from '@/lib/brand/workspace'
import { workspaceHasChiefOfStaff } from '@/lib/foreman/availability.server'
import type { Brand } from '@rerun/contracts'

export async function loadWorkspaceBrandAction(): Promise<Brand> {
    return workspaceBrand(await requireWorkspaceId())
}

export async function loadWorkspaceHasChiefOfStaffAction(): Promise<boolean> {
    return workspaceHasChiefOfStaff(await requireWorkspaceId())
}
