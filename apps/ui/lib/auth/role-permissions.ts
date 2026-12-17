import { DEFAULT_ROLE_PERMISSIONS, PERMISSION_KEYS, rolePermissions, type PermissionKey, type WorkspaceRoleKind } from '@rerun/contracts'

import type { Enums } from '@/app/api/database.types'

// The role a membership row holds, read with it in one go (the session, the hub's actors, the board).
// Server and browser alike.
export const ROLE_OF_MEMBERSHIP = { roleRow: { table: 'workspace_roles', foreignKey: 'workspace_roles!workspace_members_role_fkey', columns: ['id', 'kind', 'permissions'] } } as const

export type MembershipRoleRow = { id: string; kind: string; permissions: string[] | null }

const ALL: ReadonlySet<PermissionKey> = new Set(PERMISSION_KEYS)
const MEMBER: ReadonlySet<PermissionKey> = new Set(DEFAULT_ROLE_PERMISSIONS.member)

// What the legacy column grants: a row read without its role (a test, a database still behind) keeps
// exactly the rights it had before roles.
export function legacyPermissions(role: Enums<'workspace_role'> | null | undefined): ReadonlySet<PermissionKey> {
    return role === 'admin' ? ALL : MEMBER
}

export function permissionsOfMembership(row: { role: Enums<'workspace_role'>; roleRow?: MembershipRoleRow | null }): ReadonlySet<PermissionKey> {
    if (!row.roleRow) return legacyPermissions(row.role)
    return rolePermissions({ kind: row.roleRow.kind as WorkspaceRoleKind, permissions: row.roleRow.permissions })
}
