'use server'

import type { WorkspaceRoleEntry } from '@rerun/contracts'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { requirePermission } from '@/app/api/_auth/permissions'
import { assignMemberRole, createRole, deleteRole, listWorkspaceRoles, renameRole, resetRole, setRolePermissions } from '@/app/api/_services/roles.service'
import { failureOf } from '@/lib/i18n/action-error'

import type { ActionResult } from './space.actions'

// Every member reads the roles: the page shows them what each one may do.
export async function listRolesAction(): Promise<ActionResult<{ roles: WorkspaceRoleEntry[] }>> {
    try {
        const { workspace, supabase } = await requireWorkspaceContext()
        return { ok: true, roles: await listWorkspaceRoles(supabase, workspace.id) }
    } catch (err) {
        return failureOf(err, 'generic')
    }
}

export async function createRoleAction(name: string, permissions: string[]): Promise<ActionResult<{ role: WorkspaceRoleEntry }>> {
    try {
        return await createRole(await requirePermission('members.roles'), name, permissions)
    } catch (err) {
        return failureOf(err, 'generic')
    }
}

// `seen`: the list the page held before the change, so a change made meanwhile by someone else stays.
export async function setRolePermissionsAction(roleId: string, permissions: string[], seen?: string[]): Promise<ActionResult> {
    try {
        return await setRolePermissions(await requirePermission('members.roles'), roleId, permissions, seen)
    } catch (err) {
        return failureOf(err, 'generic')
    }
}

export async function renameRoleAction(roleId: string, name: string): Promise<ActionResult> {
    try {
        return await renameRole(await requirePermission('members.roles'), roleId, name)
    } catch (err) {
        return failureOf(err, 'generic')
    }
}

export async function resetRoleAction(roleId: string): Promise<ActionResult> {
    try {
        return await resetRole(await requirePermission('members.roles'), roleId)
    } catch (err) {
        return failureOf(err, 'generic')
    }
}

export async function deleteRoleAction(roleId: string, replacementId: string | null): Promise<ActionResult> {
    try {
        return await deleteRole(await requirePermission('members.roles'), roleId, replacementId)
    } catch (err) {
        return failureOf(err, 'generic')
    }
}

export async function setMemberRoleIdAction(targetUserId: string, roleId: string): Promise<ActionResult> {
    try {
        return await assignMemberRole(await requirePermission('members.manage', 'adminOnlyMembers'), targetUserId, roleId)
    } catch (err) {
        return failureOf(err, 'changeRoleFailed')
    }
}
