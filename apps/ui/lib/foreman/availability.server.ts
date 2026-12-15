import 'server-only'

import { FULL_ACCESS, hasChiefOfStaff, isWhiteLabel } from '@rerun/contracts'

import { COWORKER_NOT_FOUND } from '@/app/api/_auth/access'
import { AuthorizationError } from '@/app/api/_auth/ownership'
import { workspaceBrand } from '@/lib/brand/workspace'
import { workspaceFeaturesOf } from '@/lib/workspace/features.server'

// A white label workspace its organization gave no Chief of Staff answers on its routes as for a
// coworker that does not exist. The organization's own team reads the same answer as its client.
export async function workspaceHasChiefOfStaff(workspaceId: number): Promise<boolean> {
    const brand = await workspaceBrand(workspaceId)
    return hasChiefOfStaff(brand, isWhiteLabel(brand) ? await workspaceFeaturesOf(workspaceId) : FULL_ACCESS)
}

export async function assertChiefOfStaff(workspaceId: number): Promise<void> {
    if (!(await workspaceHasChiefOfStaff(workspaceId))) throw new AuthorizationError(COWORKER_NOT_FOUND)
}

export function chiefOfStaffRefusal(): Response {
    return Response.json({ error: COWORKER_NOT_FOUND }, { status: 404 })
}
