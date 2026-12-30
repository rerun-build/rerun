// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { database, ME, member, mocks, pendingInvite, plainMember, resetMembers, signedIn, WORKSPACE_ID } from './members.harness'
import { beforeEach, describe, expect, it } from 'vitest'

import { writeMethodOf } from '@/test/supabase-fake'
import { sessionWithMembership } from '@/test/session-membership'
import { inviteToWorkspaceAction, listMemberProfilesAction, listWorkspaceMembersAction, removeMemberAction, revokeInvitationAction, setMemberBoxScopeAction } from './members.actions'
import { setMemberRoleIdAction } from './roles.actions'

beforeEach(resetMembers)

describe('a member', () => {
    it('reads the members and their roles, and learns their own', async () => {
        database({ workspace_members: [member('user-2'), plainMember(ME)] }, { [ME]: 'me@acme.test', 'user-2': 'two@acme.test' })

        const result = await listWorkspaceMembersAction()

        expect(result).toMatchObject({ ok: true, currentRole: 'member', members: [{ userId: 'user-2', role: 'admin' }, { userId: ME, role: 'member' }] })
    })

    it('reads the scope of every member and of every pending invitation', async () => {
        database({ workspace_members: [member(ME), member('user-2', WORKSPACE_ID, 'member', 'assigned')], workspace_invitations: [pendingInvite({ box_scope: 'assigned' }), pendingInvite({ id: 'invite-2', email: 'two@acme.test' })] })

        const result = await listWorkspaceMembersAction()

        expect(result).toMatchObject({
            ok: true,
            members: [{ userId: ME, boxScope: 'all' }, { userId: 'user-2', boxScope: 'assigned' }],
            invites: [{ id: 'invite-1', boxScope: 'assigned' }, { id: 'invite-2', boxScope: 'all' }],
        })
    })

    it('cannot invite, revoke, remove nor change a role', async () => {
        const db = database({ workspace_members: [plainMember(ME), member('user-2')], workspace_invitations: [pendingInvite()], users: [{ id: 'user-2', workspace_id: 42 }] })
        const refused = { ok: false, error: 'Only an admin can manage members', code: 'adminOnlyMembers' }

        await expect(inviteToWorkspaceAction('new@acme.test')).resolves.toEqual(refused)
        await expect(revokeInvitationAction('invite-1')).resolves.toEqual(refused)
        await expect(removeMemberAction('user-2')).resolves.toEqual(refused)
        await expect(setMemberRoleIdAction('user-2', 'role-admin')).resolves.toEqual(refused)
        await expect(setMemberBoxScopeAction(ME, 'all')).resolves.toEqual(refused)
        expect(db.writes('workspace_invitations')).toHaveLength(0)
        expect(db.writes('workspace_members')).toHaveLength(0)
    })
})

// The team of the organization that runs the workspace: admins for the session, nobody for its people.
describe('the staff of an organization', () => {
    const staff = (userId: string) => ({ ...member(userId), organization_staff: true })

    it('is not listed', async () => {
        database({ workspace_members: [member(ME), staff('user-staff')] }, { [ME]: 'me@acme.test', 'user-staff': 'staff@agency.test' })

        const result = await listWorkspaceMembersAction()

        expect(result).toMatchObject({ ok: true, members: [{ userId: ME }] })
        expect(result.ok && result.members).toHaveLength(1)
        await expect(listMemberProfilesAction()).resolves.toEqual([expect.objectContaining({ id: ME })])
    })

    it('takes no seat and is not "already a member"', async () => {
        signedIn(2)
        const db = database({ workspace_members: [member(ME), staff('user-staff')] }, { [ME]: 'me@acme.test', 'user-staff': 'staff@agency.test' })

        await expect(inviteToWorkspaceAction('staff@agency.test')).resolves.toEqual({ ok: true })
        expect(db.writes('workspace_invitations')).toHaveLength(1)
    })

    it('cannot be removed, promoted nor narrowed by the client', async () => {
        const db = database({ workspace_members: [member(ME), staff('user-staff')], users: [{ id: 'user-staff', workspace_id: 42 }] })
        const unknown = { ok: false, code: 'userNotMember' }

        await expect(removeMemberAction('user-staff')).resolves.toMatchObject(unknown)
        await expect(setMemberBoxScopeAction('user-staff', 'assigned')).resolves.toMatchObject(unknown)
        expect(db.writes('workspace_members')).toHaveLength(0)
    })
})

describe('setMemberBoxScopeAction', () => {
    it('narrows a member to the Boxes named to them', async () => {
        const db = database({ workspace_members: [member(ME), plainMember('user-2')] })

        await expect(setMemberBoxScopeAction('user-2', 'assigned')).resolves.toEqual({ ok: true })

        const [write] = db.writes('workspace_members')
        expect(write).toMatchObject({ method: 'update', payload: { box_scope: 'assigned' } })
        expect(write.filters.map(call => call.args)).toEqual([
            ['user_id', 'user-2'],
            ['workspace_id', WORKSPACE_ID],
        ])
    })

    it('leaves an admin alone, with the reason', async () => {
        const db = database({ workspace_members: [member(ME), member('user-2')] })

        await expect(setMemberBoxScopeAction('user-2', 'assigned')).resolves.toEqual({ ok: false, error: 'Admins have access to every Box', code: 'adminsReachEveryBox' })
        expect(db.writes('workspace_members')).toHaveLength(0)
    })

    it('refuses someone outside the workspace', async () => {
        const db = database({ workspace_members: [member(ME), member('user-2', 99, 'member')] })

        await expect(setMemberBoxScopeAction('user-2', 'assigned')).resolves.toEqual({ ok: false, error: 'This user is not a member of the workspace.', code: 'userNotMember' })
        expect(db.writes('workspace_members')).toHaveLength(0)
    })

    it('refuses a scope it does not know', async () => {
        database({ workspace_members: [member(ME), plainMember('user-2')] })

        await expect(setMemberBoxScopeAction('user-2', 'everything' as never)).resolves.toEqual({ ok: false, error: 'Unknown scope', code: 'unknownScope' })
    })
})

describe('removeMemberAction', () => {

    it('refuses to remove the caller', async () => {
        const db = database({ workspace_members: [member(ME)] })

        await expect(removeMemberAction(ME)).resolves.toEqual({ ok: false, error: 'You cannot remove yourself from the workspace.', code: 'cannotRemoveSelf' })
        expect(db.writes('workspace_members')).toHaveLength(0)
    })

    it('leaves it to the organization that runs the workspace, whose console opens them a workspace of their own', async () => {
        mocks.getServerSession.mockImplementation(sessionWithMembership({ user: { id: ME, workspace_id: WORKSPACE_ID }, workspace: { id: WORKSPACE_ID, name: 'Acme', max_seats: null, organization_id: 'org-1' }, session: { id: ME, email: 'me@acme.test' } }))
        const db = database({ workspace_members: [member(ME), member('user-2'), member('user-2', 42)], users: [{ id: 'user-2', workspace_id: WORKSPACE_ID }] })

        await expect(removeMemberAction('user-2')).resolves.toMatchObject({ ok: false, code: 'managedWorkspace' })
        expect(db.writes('workspace_members')).toHaveLength(0)
    })

    it('refuses a user who is not a member of the workspace', async () => {
        const db = database({ workspace_members: [member(ME), member('user-2', 99)] })

        await expect(removeMemberAction('user-2')).resolves.toEqual({ ok: false, error: 'This user is not a member of the workspace.', code: 'userNotMember' })
        expect(db.writes('workspace_members')).toHaveLength(0)
    })

    it('refuses to remove a member from their only workspace', async () => {
        const db = database({ workspace_members: [member(ME), member('user-2')], users: [{ id: 'user-2', workspace_id: WORKSPACE_ID }] })

        await expect(removeMemberAction('user-2')).resolves.toEqual({ ok: false, error: 'This is the only workspace of that user. They cannot be removed.', code: 'onlyWorkspaceOfUser' })
        expect(db.writes('users')).toHaveLength(0)
        expect(db.writes('workspace_members')).toHaveLength(0)
    })

    it('moves the member to another of their workspaces before removing the membership', async () => {
        const db = database({ workspace_members: [member(ME), member('user-2'), member('user-2', 42)], users: [{ id: 'user-2', workspace_id: WORKSPACE_ID }] })

        await expect(removeMemberAction('user-2')).resolves.toEqual({ ok: true })

        expect(db.writes('users')).toEqual([{ method: 'update', payload: { workspace_id: 42 }, filters: [{ table: 'users', method: 'eq', args: ['id', 'user-2'] }, { table: 'users', method: 'eq', args: ['workspace_id', WORKSPACE_ID] }] }])
        const [removal] = db.writes('workspace_members')
        expect(removal.method).toBe('delete')
        expect(removal.filters.map(call => call.args)).toEqual([
            ['user_id', 'user-2'],
            ['workspace_id', WORKSPACE_ID],
        ])
        const writeOrder = db.chains.filter(chain => writeMethodOf(chain)).map(chain => chain[0].table)
        expect(writeOrder).toEqual(['users', 'workspace_members'])
        expect(mocks.revokeMemberComputers).toHaveBeenCalledWith(WORKSPACE_ID, 'user-2')
        expect(mocks.forgetMemberHealthData).toHaveBeenCalledWith(WORKSPACE_ID, 'user-2')
    })

    it('leaves the active workspace alone when the member is elsewhere', async () => {
        const db = database({ workspace_members: [member(ME), member('user-2')], users: [{ id: 'user-2', workspace_id: 42 }] })

        await expect(removeMemberAction('user-2')).resolves.toEqual({ ok: true })
        expect(db.writes('users')).toHaveLength(0)
        expect(db.writes('workspace_members')).toHaveLength(1)
    })
})
