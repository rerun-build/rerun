import { toBoxScope, type BoxScope } from '@/app/api/_auth/box-scope'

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

export function boxAccessRule({ admin, grant, boxScope, visibility }: { admin: boolean; grant: AccessLevel | null; boxScope: BoxScope; visibility: string | null | undefined }): BoxAccess {
    if (admin) return 'manage'
    if (grant) return grant
    return boxScope === 'all' && toVisibility(visibility) === 'workspace' ? 'use' : 'none'
}

export type SpaceGrant = { space_id: string; user_id: string; access: string }

export type BoxViewer = { userId: string | null; role: 'admin' | 'member' | null; boxScope: BoxScope | null }

export function boxAccessFor(viewer: BoxViewer, space: { id: string; visibility?: string | null } | null | undefined, grants: readonly SpaceGrant[]): BoxAccess {
    if (!space || !viewer.userId || !viewer.role) return 'none'
    const grant = grants.find(row => row.space_id === space.id && row.user_id === viewer.userId)
    return boxAccessRule({ admin: viewer.role === 'admin', grant: toAccessLevel(grant?.access), boxScope: toBoxScope(viewer.boxScope), visibility: space.visibility })
}

export const BOX_MANAGE_REASON = 'Only an admin or a manager of this Box can change this'
export const BOX_MANAGE_ACTION_REASON = 'Only an admin or a manager of this Box can do this'
export const ACCESS_LOST_MESSAGE = 'You no longer have access to this Box'
