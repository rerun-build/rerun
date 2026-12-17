import { DEFAULT_ROLE_PERMISSIONS, PERMISSION_KEYS, rolePermissions, type PermissionKey, type WorkspaceRoleKind } from '@rerun/contracts'

import type { Enums } from '@/app/api/database.types'

// The role a membership row holds, read with it in one go (the session, the hub's actors, the board).
// Server and browser alike.
export const ROLE_OF_MEMBERSHIP = { roleRow: { table: 'workspace_roles', foreignKey: 'workspace_roles!workspace_members_role_fkey', columns: ['id', 'kind', 'permissions'] } } as const

type MembershipRoleRow = { id: string; kind: string; permissions: string[] | null }

const ALL: ReadonlySet<PermissionKey> = new Set(PERMISSION_KEYS)
const MEMBER: ReadonlySet<PermissionKey> = new Set(DEFAULT_ROLE_PERMISSIONS.member)

// What the legacy column grants: a row read without its role (a fixture) keeps exactly the rights it
// had before roles.
export function legacyPermissions(role: Enums<'workspace_role'> | null | undefined): ReadonlySet<PermissionKey> {
    return role === 'admin' ? ALL : MEMBER
}

type MembershipWithRole = { role: Enums<'workspace_role'>; roleRow?: MembershipRoleRow | null }

export function permissionsOfMembership(row: MembershipWithRole): ReadonlySet<PermissionKey> {
    if (!row.roleRow) return legacyPermissions(row.role)
    return rolePermissions({ kind: row.roleRow.kind as WorkspaceRoleKind, permissions: row.roleRow.permissions })
}

// Whether a membership holds the Admin role, the one a workspace always keeps. A row read without its
// role is a fixture: the database gives every row one (role_id is not null).
export function isAdminMembership(row: MembershipWithRole): boolean {
    return row.roleRow ? row.roleRow.kind === 'admin' : row.role === 'admin'
}

// How the audit log, which keeps English, names a role.
export function roleLabelOf(role: { kind: string; defaultKey?: string | null; name?: string | null }): string {
    if (role.kind === 'admin') return 'Admin'
    if (role.name) return role.name
    return role.defaultKey ? role.defaultKey[0].toUpperCase() + role.defaultKey.slice(1) : 'Role'
}
