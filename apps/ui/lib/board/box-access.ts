import { accessReaches, boxAccessOf as roleBoxAccess, permissionBoxLevel, type PermissionKey } from '@rerun/contracts'

import { toBoxScope, type BoxScope } from '@/app/api/_auth/box-scope'
import { legacyPermissions } from '@/lib/auth/role-permissions'

// The access rule of a Box, for the server (app/api/_auth/access.ts) and the board alike; the database
// holds the same in visible_space_ids(). The board only decides which buttons are open with it: every
// write is checked again on the server and by RLS.
export type BoxAccess = 'none' | 'use' | 'manage'
export type AccessLevel = 'use' | 'manage'
export type SpaceVisibility = 'workspace' | 'restricted'

// A Box read without the field is open, as the column's default; any value but `workspace` is closed,
// as visible_space_ids() reads it.
export function toVisibility(value: string | null | undefined): SpaceVisibility {
    return value == null || value === 'workspace' ? 'workspace' : 'restricted'
}

export function toAccessLevel(value: string | null | undefined): AccessLevel | null {
    return value === 'manage' || value === 'use' ? value : null
}

// The role says what, the Box says where: a role with every Box in hand manages them all, one that sees
// every Box uses them all (packages/contracts/src/permissions.ts).
export function boxAccessRule({ permissions, grant, boxScope, visibility }: { permissions: ReadonlySet<PermissionKey>; grant: AccessLevel | null; boxScope: BoxScope; visibility: string | null | undefined }): BoxAccess {
    return roleBoxAccess({ permissions, grant, boxScope, visibility: toVisibility(visibility) })
}

export type SpaceGrant = { space_id: string; user_id: string; access: string }

// `permissions` are the role's; a viewer read without them (a fixture) holds what its legacy role did.
export type BoxViewer = { userId: string | null; role: 'admin' | 'member' | null; boxScope: BoxScope | null; permissions?: ReadonlySet<PermissionKey> | null }

export function viewerPermissions(viewer: Pick<BoxViewer, 'role' | 'permissions'>): ReadonlySet<PermissionKey> {
    return viewer.permissions ?? legacyPermissions(viewer.role)
}

export function boxAccessFor(viewer: BoxViewer, space: { id: string; visibility?: string | null } | null | undefined, grants: readonly SpaceGrant[]): BoxAccess {
    if (!space || !viewer.userId || !viewer.role) return 'none'
    const grant = grants.find(row => row.space_id === space.id && row.user_id === viewer.userId)
    return boxAccessRule({ permissions: viewerPermissions(viewer), grant: toAccessLevel(grant?.access), boxScope: toBoxScope(viewer.boxScope), visibility: space.visibility })
}

// Why a gesture is closed, or null when it is open: the organization switched it off, the role lacks
// it, or the Box is not reached at the level it asks. The role comes before the Box: managing the Box
// would not open what the role does not hold.
export type PermissionRefusal = 'feature' | 'role' | 'box' | null

export function permissionRefusal({ permissions, key, access, open = true }: { permissions: ReadonlySet<PermissionKey>; key: PermissionKey; access: BoxAccess; open?: boolean }): PermissionRefusal {
    if (!open) return 'feature'
    if (!permissions.has(key)) return 'role'
    const need = permissionBoxLevel(key)
    return need && !accessReaches(access, need) ? 'box' : null
}

// The board's own writes, outside React: the role holds the permission in every one of these Boxes.
export function viewerCanInSpaces(viewer: BoxViewer, key: PermissionKey, spaces: readonly { id: string; visibility?: string | null }[], grants: readonly SpaceGrant[], spaceIds: (string | null | undefined)[]): boolean {
    if (!viewer.role) return false
    const permissions = viewerPermissions(viewer)
    return spaceIds.every(spaceId => permissionRefusal({ permissions, key, access: boxAccessFor(viewer, spaceId ? spaces.find(space => space.id === spaceId) : undefined, grants) }) === null)
}

export const BOX_MANAGE_REASON = 'Only an admin or a manager of this Box can change this'
export const BOX_MANAGE_ACTION_REASON = 'Only an admin or a manager of this Box can do this'
export const ACCESS_LOST_MESSAGE = 'You no longer have access to this Box'
