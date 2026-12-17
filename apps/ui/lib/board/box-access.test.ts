import { DEFAULT_ROLE_PERMISSIONS } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'
import { legacyPermissions } from '@/lib/auth/role-permissions'
import { boxAccessFor, boxAccessRule, permissionRefusal, toVisibility, viewerCanInSpaces, type BoxViewer, type SpaceGrant } from './box-access'

const open = { id: 'open', visibility: 'workspace' }
const closed = { id: 'closed', visibility: 'restricted' }
const grants: SpaceGrant[] = [
    { space_id: 'closed', user_id: 'u-use', access: 'use' },
    { space_id: 'open', user_id: 'u-manage', access: 'manage' },
]

describe('boxAccessFor', () => {
    it('gives an admin every Box to manage', () => {
        expect(boxAccessFor({ userId: 'a', role: 'admin', boxScope: 'assigned' }, closed, [])).toBe('manage')
    })

    it('lets a member scoped to all use the open Boxes only', () => {
        const member = { userId: 'm', role: 'member' as const, boxScope: 'all' as const }
        expect(boxAccessFor(member, open, grants)).toBe('use')
        expect(boxAccessFor(member, closed, grants)).toBe('none')
    })

    it('lets a member scoped to assigned reach only what is named to them', () => {
        expect(boxAccessFor({ userId: 'm', role: 'member', boxScope: 'assigned' }, open, grants)).toBe('none')
        expect(boxAccessFor({ userId: 'u-use', role: 'member', boxScope: 'assigned' }, closed, grants)).toBe('use')
        expect(boxAccessFor({ userId: 'u-manage', role: 'member', boxScope: 'assigned' }, open, grants)).toBe('manage')
    })

    it('reads nothing while the session is still loading', () => {
        expect(boxAccessFor({ userId: 'm', role: null, boxScope: null }, open, grants)).toBe('none')
        expect(boxAccessFor({ userId: null, role: 'admin', boxScope: 'all' }, open, grants)).toBe('none')
        expect(boxAccessFor({ userId: 'm', role: 'member', boxScope: 'all' }, undefined, grants)).toBe('none')
    })
})

describe('an unknown visibility', () => {
    const member: BoxViewer = { userId: 'm', role: 'member', boxScope: 'all' }

    it('closes the Box on the board, as on the server and in visible_space_ids()', () => {
        expect(boxAccessFor(member, { id: 'odd', visibility: 'members' }, [])).toBe('none')
        expect(boxAccessRule({ permissions: legacyPermissions('member'), grant: null, boxScope: 'all', visibility: 'members' })).toBe('none')
        expect(toVisibility('members')).toBe('restricted')
    })

    it('keeps a missing visibility open, as the column defaults to it', () => {
        expect(boxAccessFor(member, { id: 'new' }, [])).toBe('use')
        expect(toVisibility(null)).toBe('workspace')
    })

    it('leaves the admins and the grants as they are', () => {
        expect(boxAccessRule({ permissions: legacyPermissions('admin'), grant: null, boxScope: 'assigned', visibility: 'members' })).toBe('manage')
        expect(boxAccessFor({ userId: 'u', role: 'member', boxScope: 'assigned' }, { id: 'odd', visibility: 'members' }, [{ space_id: 'odd', user_id: 'u', access: 'use' }])).toBe('use')
    })
})

describe('a gesture in a Box', () => {
    const viewerRole = new Set(DEFAULT_ROLE_PERMISSIONS.viewer)
    const memberRole = new Set(DEFAULT_ROLE_PERMISSIONS.member)
    // Both named `manage` on the open Box.
    const viewer: BoxViewer = { userId: 'u-manage', role: 'member', boxScope: 'assigned', permissions: viewerRole }
    const member: BoxViewer = { userId: 'u-manage', role: 'member', boxScope: 'assigned', permissions: memberRole }

    it('stays closed to a Viewer named manage on the Box: the role is the ceiling', () => {
        expect(boxAccessFor(viewer, open, grants)).toBe('manage')
        for (const key of ['coworkers.edit', 'coworkers.create', 'coworkers.delete', 'boxes.delete'] as const) {
            expect(viewerCanInSpaces(viewer, key, [open], grants, ['open'])).toBe(false)
            expect(permissionRefusal({ permissions: viewerRole, key, access: 'manage' })).toBe('role')
        }
    })

    it('leaves a Member every gesture of a Box it manages, and none of a Box it only uses', () => {
        for (const key of ['coworkers.edit', 'coworkers.create', 'coworkers.delete', 'coworkers.share', 'apps.connect', 'boxes.delete'] as const) {
            expect(viewerCanInSpaces(member, key, [open], grants, ['open'])).toBe(true)
            expect(permissionRefusal({ permissions: memberRole, key, access: 'use' })).toBe('box')
        }
        expect(viewerCanInSpaces({ ...member, userId: 'u-use' }, 'coworkers.edit', [closed], grants, ['closed'])).toBe(false)
    })

    it('asks only use for a permission of level use, and says the organization closed it first', () => {
        expect(permissionRefusal({ permissions: memberRole, key: 'coworkers.use', access: 'use' })).toBeNull()
        expect(permissionRefusal({ permissions: memberRole, key: 'coworkers.edit', access: 'manage', open: false })).toBe('feature')
    })

    it('opens nothing while the session is still loading', () => {
        expect(viewerCanInSpaces({ ...member, role: null }, 'coworkers.edit', [open], grants, ['open'])).toBe(false)
    })
})
