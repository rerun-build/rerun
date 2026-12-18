import { DEFAULT_ROLE_PERMISSIONS, FOREMAN_AGENT_ID, FULL_ACCESS, PERMISSION_KEYS, type Box, type PermissionKey } from '@rerun/contracts'

import { BOX_MANAGE_REASON, boxForNewCoworker, canManage, coworkerManageLock, foremanManageLock, isAdminRole, knownCoworkerAccess, manageableBoxes, manageLock, manageReason, modelLock, NO_MANAGED_BOX, newCoworkerBlocker, OPEN_LOCK, ROLE_REASON, UNKNOWN_ACCESS, workspacePermissions } from '@/auth/access'

const box = (id: string, patch: Partial<Box> = {}): Box => ({ id, name: id, createdAt: null, managed: true, ...patch })
const ADMIN: ReadonlySet<PermissionKey> = new Set(PERMISSION_KEYS)
const MEMBER: ReadonlySet<PermissionKey> = new Set(DEFAULT_ROLE_PERMISSIONS.member)
const MANAGER: ReadonlySet<PermissionKey> = new Set(DEFAULT_ROLE_PERMISSIONS.manager)
const VIEWER: ReadonlySet<PermissionKey> = new Set(DEFAULT_ROLE_PERMISSIONS.viewer)

describe('access', () => {
    it('treats a member as the only role that does not run the workspace, an older hub included', () => {
        expect(isAdminRole('admin')).toBe(true)
        expect(isAdminRole('member')).toBe(false)
        expect(isAdminRole(undefined)).toBe(true)
    })

    it('reads the permissions the hub sends, a key this build does not know skipped', () => {
        const permissions = workspacePermissions({ role: 'member', permissions: ['coworkers.use', 'brain.read', 'rockets.launch'] })
        expect([...permissions]).toEqual(['coworkers.use', 'brain.read'])
        expect(workspacePermissions({ role: 'member', permissions: [] }).size).toBe(0)
    })

    it('reads an Admin as every permission, whatever list an older hub sends', () => {
        expect(workspacePermissions({ role: 'admin', permissions: ['coworkers.use'] })).toEqual(ADMIN)
    })

    it('falls back on the legacy role for a hub older than roles made of permissions, and on admin for a copy with no role', () => {
        expect(workspacePermissions({ role: 'admin' })).toEqual(ADMIN)
        expect(workspacePermissions({ role: 'member' })).toEqual(MEMBER)
        expect(workspacePermissions(undefined)).toEqual(ADMIN)
        expect(workspacePermissions(null)).toEqual(ADMIN)
    })

    it("keeps within the organization's switches when it sends them", () => {
        const features = { ...FULL_ACCESS, aiProviders: false, coworkerConfig: 'view' as const }
        const permissions = workspacePermissions({ role: 'admin', permissions: [...PERMISSION_KEYS], features })
        expect(permissions.has('ai.providers')).toBe(false)
        // A make-up only read leaves the routines, names and models to whoever edits coworkers.
        expect(permissions.has('coworkers.edit')).toBe(true)
        expect(permissions.has('coworkers.create')).toBe(true)
        expect(workspacePermissions({ role: 'admin', permissions: [...PERMISSION_KEYS], features: FULL_ACCESS })).toEqual(ADMIN)
    })

    it('lets the caller change a coworker unless they only use its Box', () => {
        expect(canManage('manage')).toBe(true)
        expect(canManage('use')).toBe(false)
        expect(canManage(undefined)).toBe(true)
        expect(manageReason('use')).toBe(BOX_MANAGE_REASON)
        expect(manageReason('manage')).toBeNull()
        expect(manageReason(undefined)).toBeNull()
    })

    it('offers a new coworker only the Boxes the caller manages, an older hub keeping every Box', () => {
        const boxes = [box('sales', { access: 'use' }), box('ops', { access: 'manage' }), box('legacy')]
        expect(manageableBoxes(boxes).map(entry => entry.id)).toEqual(['ops', 'legacy'])
        expect(manageableBoxes([box('sales', { access: 'use' })])).toEqual([])
    })

    it('keeps the Box asked for only when it can take the coworker', () => {
        const manageable = [box('ops'), box('legacy')]
        expect(boxForNewCoworker(manageable, 'legacy')).toBe('legacy')
        expect(boxForNewCoworker(manageable, 'sales')).toBe('ops')
        expect(boxForNewCoworker(manageable, null)).toBe('ops')
        expect(boxForNewCoworker([], 'sales')).toBeNull()
    })

    it('tells a member with no Box to manage what they need, whoever manages every Box that the workspace has none', () => {
        expect(newCoworkerBlocker({ failed: false, manageable: null, permissions: MEMBER })).toBeNull()
        expect(newCoworkerBlocker({ failed: false, manageable: [box('ops')], permissions: MEMBER })).toBeNull()
        expect(newCoworkerBlocker({ failed: false, manageable: [], permissions: MEMBER })).toBe(NO_MANAGED_BOX)
        expect(newCoworkerBlocker({ failed: false, manageable: [], permissions: ADMIN })).toBe('noBoxYet')
        expect(newCoworkerBlocker({ failed: false, manageable: [], permissions: MANAGER })).toBe('noBoxYet')
        expect(newCoworkerBlocker({ failed: true, manageable: null, permissions: ADMIN })).toBe('boxesFailed')
    })

    it('offers no new coworker to a role that does not create them, whatever its Boxes', () => {
        expect(newCoworkerBlocker({ failed: false, manageable: [box('ops')], permissions: VIEWER })).toBe(ROLE_REASON)
        expect(newCoworkerBlocker({ failed: true, manageable: null, permissions: VIEWER })).toBe(ROLE_REASON)
    })

    it('reads a coworker access from the board first, then from its copies in order, and says when none knows it', () => {
        expect(knownCoworkerAccess('a1', { agents: [{ id: 'a1', access: 'manage' }], views: [{ agent: { access: 'use' } }] })).toEqual({ known: true, access: 'manage' })
        expect(knownCoworkerAccess('a1', { agents: [{ id: 'a2', access: 'manage' }], views: [null, { agent: { access: 'use' } }] })).toEqual({ known: true, access: 'use' })
        expect(knownCoworkerAccess('a1', { views: [{ agent: { access: 'use' } }, { agent: { access: 'manage' } }] })).toEqual({ known: true, access: 'use' })
        expect(knownCoworkerAccess('a1', { agents: [{ id: 'a1' }] })).toEqual({ known: true, access: undefined })
        expect(knownCoworkerAccess('a2', { agents: [{ id: 'a1', access: 'use' }], views: [null, undefined] })).toEqual(UNKNOWN_ACCESS)
        expect(knownCoworkerAccess('a1', {})).toEqual(UNKNOWN_ACCESS)
    })

    it('hands the Foreman to everyone without asking', () => {
        expect(knownCoworkerAccess(FOREMAN_AGENT_ID, {})).toEqual({ known: true, access: 'manage' })
        expect(knownCoworkerAccess(FOREMAN_AGENT_ID, { agents: [{ id: FOREMAN_AGENT_ID, access: 'use' }] })).toEqual({ known: true, access: 'manage' })
    })

    it('greys a control without a word while the level is unknown, with the reason for a Box only used', () => {
        expect(manageLock(UNKNOWN_ACCESS, MEMBER)).toEqual({ locked: true, reason: null })
        expect(manageLock({ known: true, access: 'use' }, MEMBER)).toEqual({ locked: true, reason: BOX_MANAGE_REASON })
        expect(manageLock({ known: true, access: 'manage' }, MEMBER)).toEqual(OPEN_LOCK)
        expect(manageLock({ known: true, access: undefined }, MEMBER)).toEqual(OPEN_LOCK)
    })

    it('greys what changes a coworker for a role that does not edit them, even on a Box it manages', () => {
        expect(manageLock({ known: true, access: 'manage' }, VIEWER)).toEqual({ locked: true, reason: ROLE_REASON })
        expect(manageLock(UNKNOWN_ACCESS, VIEWER)).toEqual({ locked: true, reason: ROLE_REASON })
    })

    it('asks the permission of the gesture, as the hub does', () => {
        const editsOnly: ReadonlySet<PermissionKey> = new Set(['coworkers.edit'])
        expect(manageLock({ known: true, access: 'manage' }, editsOnly)).toEqual(OPEN_LOCK)
        expect(manageLock({ known: true, access: 'manage' }, editsOnly, 'coworkers.delete')).toEqual({ locked: true, reason: ROLE_REASON })
        expect(manageLock({ known: true, access: 'manage' }, new Set<PermissionKey>(['apps.connect']), 'apps.connect')).toEqual(OPEN_LOCK)
        expect(foremanManageLock(new Set<PermissionKey>(['chiefOfStaff.configure']), 'apps.connect')).toEqual({ locked: true, reason: ROLE_REASON })
    })

    it('opens what changes the Chief of Staff to a role that configures it, and says why to another', () => {
        expect(foremanManageLock(ADMIN)).toEqual(OPEN_LOCK)
        expect(foremanManageLock(MANAGER)).toEqual({ locked: true, reason: ROLE_REASON })
        expect(coworkerManageLock(FOREMAN_AGENT_ID, { known: true, access: 'manage' }, MEMBER)).toEqual({ locked: true, reason: ROLE_REASON })
        expect(coworkerManageLock('scout', { known: true, access: 'manage' }, MEMBER)).toEqual(OPEN_LOCK)
    })

    it("leaves the Chief of Staff's model to every role, a coworker's to the roles that edit it in its Box", () => {
        expect(modelLock(FOREMAN_AGENT_ID, { known: true, access: 'manage' }, VIEWER)).toEqual(OPEN_LOCK)
        expect(modelLock('scout', { known: true, access: 'manage' }, VIEWER)).toEqual({ locked: true, reason: ROLE_REASON })
        expect(modelLock('scout', { known: true, access: 'use' }, MEMBER)).toEqual({ locked: true, reason: BOX_MANAGE_REASON })
        expect(modelLock('scout', { known: true, access: 'manage' }, MEMBER)).toEqual(OPEN_LOCK)
    })

    it('keeps every visible copy short, English and free of em dashes and of the word agent', () => {
        for (const copy of [BOX_MANAGE_REASON, ROLE_REASON, NO_MANAGED_BOX]) {
            expect(copy).not.toMatch(/—|\bagent/i)
            expect(copy.length).toBeLessThan(100)
        }
    })
})
