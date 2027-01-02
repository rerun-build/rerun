import { describe, expect, it } from 'vitest'

import {
    ENGINE_TOOL_PERMISSIONS,
    engineToolsDenied,
    boxAccessOf,
    canInBox,
    DEFAULT_ROLE_PERMISSIONS,
    effectivePermissions,
    grantsWithin,
    legacyRoleOf,
    PERMISSION_KEYS,
    PERMISSIONS,
    permissionOpen,
    readPermissionKeys,
    rolePermissions,
    type BoxAccess,
    type BoxLevel,
    type BoxScopeValue,
    type BoxVisibility,
    type PermissionKey,
} from './permissions.js'
import { FULL_ACCESS, WORKSPACE_ACCESS_PRESETS } from './workspace-features.js'

const admin = rolePermissions({ kind: 'admin', permissions: [] })
const member = rolePermissions({ kind: 'default', permissions: DEFAULT_ROLE_PERMISSIONS.member })
const viewer = rolePermissions({ kind: 'default', permissions: DEFAULT_ROLE_PERMISSIONS.viewer })

// What only an admin could do before roles, anywhere in the workspace.
const ADMIN_ONLY_BEFORE: PermissionKey[] = [
    'chiefOfStaff.configure',
    'boxes.seeAll',
    'boxes.manageAll',
    'boxes.access',
    'apps.manageShared',
    'apps.paid',
    'publishing.public',
    'computers.manage',
    'ai.providers',
    'ai.routing',
    'members.invite',
    'members.manage',
    'members.roles',
    'workspace.audit',
    'workspace.settings',
    'workspace.machine',
    'workspace.developers',
    'workspace.billing',
]

// The rule of Boxes before roles (apps/ui/lib/board/box-access.ts boxAccessRule).
function accessBefore(isAdmin: boolean, grant: BoxLevel | null, boxScope: BoxScopeValue, visibility: BoxVisibility): BoxAccess {
    if (isAdmin) return 'manage'
    if (grant) return grant
    return boxScope === 'all' && visibility === 'workspace' ? 'use' : 'none'
}

const GRANTS: (BoxLevel | null)[] = [null, 'use', 'manage']
const SCOPES: BoxScopeValue[] = ['all', 'assigned']
const VISIBILITIES: BoxVisibility[] = ['workspace', 'restricted']

describe('the catalog', () => {
    it('names every permission once', () => {
        expect(new Set(PERMISSION_KEYS).size).toBe(PERMISSION_KEYS.length)
        expect(PERMISSION_KEYS.length).toBe(PERMISSIONS.length)
    })

    it('lists only known permissions in the default roles', () => {
        for (const permissions of Object.values(DEFAULT_ROLE_PERMISSIONS)) for (const key of permissions) expect(PERMISSION_KEYS).toContain(key)
    })

    it('reads a stored list leniently', () => {
        expect(readPermissionKeys(['brain.read', 'brain.read', 'conversations.readTeam', 3])).toEqual(['brain.read'])
        expect(readPermissionKeys(null)).toEqual([])
    })
})

describe('the roles of before keep their rights', () => {
    it('gives Admin every permission, present and future', () => {
        expect([...admin].sort()).toEqual([...PERMISSION_KEYS].sort())
        expect(rolePermissions({ kind: 'admin', permissions: null }).size).toBe(PERMISSION_KEYS.length)
    })

    it('gives Admin and Member the same access to every Box as before', () => {
        for (const grant of GRANTS)
            for (const boxScope of SCOPES)
                for (const visibility of VISIBILITIES) {
                    expect(boxAccessOf({ permissions: admin, grant, boxScope, visibility })).toBe(accessBefore(true, grant, boxScope, visibility))
                    expect(boxAccessOf({ permissions: member, grant, boxScope, visibility })).toBe(accessBefore(false, grant, boxScope, visibility))
                }
    })

    it('gives Member nothing only an admin could do', () => {
        for (const key of ADMIN_ONLY_BEFORE) expect(member.has(key)).toBe(false)
    })

    it('lets Member configure a coworker only in a Box it manages', () => {
        expect(canInBox(member, 'coworkers.edit', 'manage')).toBe(true)
        expect(canInBox(member, 'coworkers.edit', 'use')).toBe(false)
        expect(canInBox(member, 'coworkers.use', 'use')).toBe(true)
        expect(canInBox(member, 'coworkers.use', 'none')).toBe(false)
    })

    it('reads every role but Admin as member in the APIs of before', () => {
        expect(legacyRoleOf('admin')).toBe('admin')
        for (const kind of ['default', 'custom', 'organization'] as const) expect(legacyRoleOf(kind)).toBe('member')
    })
})

describe('the role is a ceiling', () => {
    it('never lets a Viewer named manage configure a coworker', () => {
        expect(boxAccessOf({ permissions: viewer, grant: 'manage', boxScope: 'assigned', visibility: 'restricted' })).toBe('manage')
        expect(canInBox(viewer, 'coworkers.edit', 'manage')).toBe(false)
        expect(canInBox(viewer, 'coworkers.delete', 'manage')).toBe(false)
    })

    it('lets a role that sees every Box use a restricted one', () => {
        const seesAll = new Set<PermissionKey>(['boxes.seeAll'])
        expect(boxAccessOf({ permissions: seesAll, grant: null, boxScope: 'assigned', visibility: 'restricted' })).toBe('use')
    })
})

describe('the organization caps the role', () => {
    it('keeps every permission with every feature open', () => {
        expect(effectivePermissions({ kind: 'admin', permissions: [] }, FULL_ACCESS).size).toBe(PERMISSION_KEYS.length)
    })

    it('drops what a switched-off feature covers, even for Admin', () => {
        const useOnly = effectivePermissions({ kind: 'admin', permissions: [] }, WORKSPACE_ACCESS_PRESETS.useOnly)
        expect(useOnly.has('coworkers.create')).toBe(false)
        expect(useOnly.has('workspace.billing')).toBe(false)
        expect(useOnly.has('members.manage')).toBe(true)
    })

    it('leaves the routines, the name and the model of a coworker to a hidden make-up', () => {
        expect(permissionOpen({ ...FULL_ACCESS, coworkerConfig: 'hidden' }, 'coworkers.edit')).toBe(true)
    })

    it('keeps a permission open while one of its features is', () => {
        expect(permissionOpen({ ...FULL_ACCESS, apiKeys: false }, 'workspace.developers')).toBe(true)
        expect(permissionOpen({ ...FULL_ACCESS, apiKeys: false, webhooks: false }, 'workspace.developers')).toBe(false)
    })
})

describe('no escalation', () => {
    it('grants only what the person holds', () => {
        expect(grantsWithin(member, ['brain.read'])).toBe(true)
        expect(grantsWithin(member, ['brain.read', 'members.roles'])).toBe(false)
    })
})

describe('the engine tools of a person behind a run', () => {
    it('asks a permission of the catalog for every tool', () => {
        for (const key of Object.values(ENGINE_TOOL_PERMISSIONS)) expect(PERMISSION_KEYS).toContain(key)
    })

    it('denies a Viewer every tool that writes, and a Member nothing', () => {
        const viewerDenied = engineToolsDenied(new Set(DEFAULT_ROLE_PERMISSIONS.viewer))
        expect(viewerDenied).toEqual(expect.arrayContaining(['brain_write', 'brain_delete', 'schedule_create', 'trigger_create', 'agent_files_write', 'create_agent', 'mcp_remove', 'login_create']))
        expect(viewerDenied).not.toContain('brain_read')
        expect(engineToolsDenied(new Set(DEFAULT_ROLE_PERMISSIONS.member))).toEqual([])
    })

    it('opens the shared database to who reads the Brain, and its changes to who edits it', () => {
        const denied = (...permissions: PermissionKey[]) => engineToolsDenied(new Set(permissions)).filter(tool => tool.startsWith('shared_db_'))
        expect(denied('coworkers.use')).toEqual(['shared_db_query', 'shared_db_schema', 'shared_db_execute'])
        expect(denied('coworkers.use', 'brain.read')).toEqual(['shared_db_execute'])
        expect(denied('coworkers.use', 'brain.read', 'brain.edit')).toEqual([])
    })

    it("keeps the Chief of Staff's own routines and triggers to whoever may configure it, and the coworkers' files to a Member", () => {
        const member = engineToolsDenied(new Set(DEFAULT_ROLE_PERMISSIONS.member), { foreman: true })
        expect(member).toEqual(expect.arrayContaining(['schedule_create', 'schedule_delete', 'trigger_create', 'trigger_rotate_token']))
        expect(member).not.toContain('agent_files_write')
        expect(member).not.toContain('create_agent')
        expect(engineToolsDenied(new Set([...DEFAULT_ROLE_PERMISSIONS.member, 'chiefOfStaff.configure']), { foreman: true })).toEqual([])
    })
})
