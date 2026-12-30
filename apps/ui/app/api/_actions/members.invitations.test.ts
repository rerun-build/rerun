// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { afterResponse, database, linkedIdentity, ME, member, mocks, pendingInvite, resetMembers, ROLES, signedIn, tableResolver, WORKSPACE_ID, type Row } from './members.harness'
import { beforeEach, describe, expect, it } from 'vitest'

import { fakeSupabase, writeMethodOf } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { acceptInvitationAction, inviteToWorkspaceAction, joinedWorkspaceForInvitationAction, loadInvitationAction, revokeInvitationAction } from './members.actions'

beforeEach(resetMembers)

describe('inviteToWorkspaceAction', () => {
    it('refuses once members and pending invitations fill every seat', async () => {
        const db = database({ workspace_members: [member(ME), member('user-2')], workspace_invitations: [pendingInvite({ id: 'other', email: 'other@acme.test' })] }, { [ME]: 'me@acme.test', 'user-2': 'two@acme.test' })

        const result = await inviteToWorkspaceAction('third@acme.test')

        expect(result).toEqual({ ok: false, error: 'This workspace has reached its seat limit.', code: 'seatLimit' })
        expect(db.writes('workspace_invitations')).toHaveLength(0)
        expect(mocks.sendWorkspaceInviteEmail).not.toHaveBeenCalled()
    })

    it('creates a pending invitation and emails it while a seat is free', async () => {
        const db = database({ workspace_members: [member(ME)], workspace_invitations: [pendingInvite({ id: 'other', email: 'other@acme.test' })] }, { [ME]: 'me@acme.test' })

        await expect(inviteToWorkspaceAction('  New@Acme.test ')).resolves.toEqual({ ok: true })
        await afterResponse()

        const [write] = db.writes('workspace_invitations')
        expect(write.method).toBe('insert')
        expect(write.payload).toMatchObject({ workspace_id: WORKSPACE_ID, email: 'new@acme.test', invited_by: ME, status: 'pending', box_scope: 'all' })
        expect(mocks.sendWorkspaceInviteEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'new@acme.test', boardUrl: 'https://app.rerun.build/og/board?sig=x' }))
    })

    it('hands the link back to the person inviting where no email leaves', async () => {
        mocks.emailDelivery = false
        database({ workspace_members: [member(ME)], workspace_invitations: [pendingInvite()] }, { [ME]: 'me@acme.test' })

        const result = await inviteToWorkspaceAction('new@acme.test')

        expect(result).toEqual({ ok: true, inviteUrl: expect.stringMatching(/\/invite\/tok$/) })
        mocks.emailDelivery = true
    })

    it('re-sends a pending invitation without counting it against the seats again', async () => {
        const db = database({ workspace_members: [member(ME), member('user-2')], workspace_invitations: [pendingInvite()] }, { [ME]: 'me@acme.test' })

        await expect(inviteToWorkspaceAction('new@acme.test')).resolves.toEqual({ ok: true })
        await afterResponse()

        expect(db.writes('workspace_invitations')).toHaveLength(0)
        expect(mocks.sendWorkspaceInviteEmail.mock.calls[0][0].inviteUrl).toMatch(/\/invite\/tok$/)
    })

    it('writes the scope chosen for the invitation', async () => {
        const db = database({ workspace_members: [member(ME)] }, { [ME]: 'me@acme.test' })

        await expect(inviteToWorkspaceAction('new@acme.test', 'assigned')).resolves.toEqual({ ok: true })

        expect(db.writes('workspace_invitations')[0]).toMatchObject({ method: 'insert', payload: { email: 'new@acme.test', box_scope: 'assigned' } })
    })

    it('gives a re-sent pending invitation the new scope', async () => {
        const db = database({ workspace_members: [member(ME)], workspace_invitations: [pendingInvite()] }, { [ME]: 'me@acme.test' })

        await expect(inviteToWorkspaceAction('new@acme.test', 'assigned')).resolves.toEqual({ ok: true })

        expect(db.writes('workspace_invitations')).toEqual([{ method: 'update', payload: { box_scope: 'assigned' }, filters: [{ table: 'workspace_invitations', method: 'eq', args: ['id', 'invite-1'] }] }])
    })

    it('leaves a re-sent pending invitation the role it was given when none is named', async () => {
        const db = database({ workspace_members: [member(ME)], workspace_invitations: [pendingInvite({ role: 'admin', role_id: 'role-admin' })], workspace_roles: ROLES }, { [ME]: 'me@acme.test' })

        await expect(inviteToWorkspaceAction('new@acme.test')).resolves.toEqual({ ok: true })

        expect(db.writes('workspace_invitations')).toHaveLength(0)
    })

    it('reads an empty role as none named: a new invitation is a Member’s, checked like any role', async () => {
        const db = database({ workspace_members: [member(ME)], workspace_roles: ROLES }, { [ME]: 'me@acme.test' })

        await expect(inviteToWorkspaceAction('new@acme.test', 'all', '')).resolves.toEqual({ ok: true })

        expect(db.writes('workspace_invitations')[0]).toMatchObject({ method: 'insert', payload: { role_id: 'role-member' } })
    })

    it('refuses someone who is already a member', async () => {
        database({ workspace_members: [member(ME), member('user-2')] }, { [ME]: 'me@acme.test', 'user-2': 'two@acme.test' })

        await expect(inviteToWorkspaceAction('two@acme.test')).resolves.toEqual({ ok: false, error: 'This person is already a member of the workspace.', code: 'alreadyMember' })
    })

    it('invites without limit when the workspace has no seat cap', async () => {
        signedIn(null)
        const db = database({ workspace_members: [member(ME), member('user-2'), member('user-3')] }, { [ME]: 'me@acme.test' })

        await expect(inviteToWorkspaceAction('new@acme.test')).resolves.toEqual({ ok: true })
        expect(db.writes('workspace_invitations')).toHaveLength(1)
    })
})

describe('revokeInvitationAction', () => {
    it('answers not found for an invitation of another workspace, without writing', async () => {
        const db = database({ workspace_members: [member(ME)], workspace_invitations: [pendingInvite({ workspace_id: 99 })] })

        await expect(revokeInvitationAction('invite-1')).resolves.toEqual({ ok: false, error: 'Invitation not found', code: 'invitationNotFound' })
        expect(db.writes('workspace_invitations')).toHaveLength(0)
    })

    it('revokes an invitation of the workspace', async () => {
        const db = database({ workspace_members: [member(ME)], workspace_invitations: [pendingInvite()] })

        await expect(revokeInvitationAction('invite-1')).resolves.toEqual({ ok: true })
        expect(db.writes('workspace_invitations')[0]).toMatchObject({ method: 'update', payload: { status: 'revoked' } })
    })
})

describe('acceptInvitationAction', () => {
    function signedInAs(email: string, identities: Row[] = []) {
        mocks.getServerSession.mockResolvedValue({ user: { id: ME, workspace_id: 1 }, session: { id: ME, email } })
        mocks.getAuthUser.mockResolvedValue({ id: ME, email, identities })
    }

    it('refuses an invitation meant for another email', async () => {
        signedInAs('someone@else.test')
        const db = database({ workspace_invitations: [pendingInvite()] })

        const result = await acceptInvitationAction('tok')

        expect(result).toEqual({ ok: false, error: 'This invitation is for new@acme.test. Sign in with that email to accept it.', code: 'invitationForEmail', params: { email: 'new@acme.test' } })
        expect(db.chains.filter(chain => writeMethodOf(chain))).toHaveLength(0)
    })

    it('matches the email whatever its case', async () => {
        signedInAs('NEW@acme.test')
        database({ workspace_invitations: [pendingInvite()] })

        await expect(acceptInvitationAction('tok')).resolves.toEqual({ ok: true, workspaceId: WORKSPACE_ID })
    })

    it('accepts an invitation sent to the verified address of a Google account linked to the one signed in', async () => {
        signedInAs('primary@acme.test', [linkedIdentity('new@acme.test')])
        const db = database({ workspace_invitations: [pendingInvite()] })

        await expect(acceptInvitationAction('tok')).resolves.toEqual({ ok: true, workspaceId: WORKSPACE_ID })
        expect(db.writes('workspace_members')[0].payload).toMatchObject({ user_id: ME, workspace_id: WORKSPACE_ID })
    })

    it('refuses an invitation sent to a linked address nobody verified', async () => {
        signedInAs('primary@acme.test', [linkedIdentity('new@acme.test', false)])
        const db = database({ workspace_invitations: [pendingInvite()] })

        await expect(acceptInvitationAction('tok')).resolves.toMatchObject({ ok: false, code: 'invitationForEmail' })
        expect(db.chains.filter(chain => writeMethodOf(chain))).toHaveLength(0)
    })

    it('refuses an expired invitation', async () => {
        signedInAs('new@acme.test')
        const db = database({ workspace_invitations: [pendingInvite({ expires_at: new Date(Date.now() - 1000).toISOString() })] })

        await expect(acceptInvitationAction('tok')).resolves.toEqual({ ok: false, error: 'This invitation has expired.', code: 'invitationExpired' })
        expect(db.writes('workspace_members')).toHaveLength(0)
    })

    it('refuses an invitation that is no longer pending', async () => {
        signedInAs('new@acme.test')
        const db = database({ workspace_invitations: [pendingInvite({ status: 'revoked' })] })

        await expect(acceptInvitationAction('tok')).resolves.toEqual({ ok: false, error: 'This invitation is no longer valid.', code: 'invitationInvalid' })
        expect(db.writes('workspace_members')).toHaveLength(0)
    })

    it('refuses a visitor who is not signed in', async () => {
        mocks.getServerSession.mockResolvedValue({ user: null, session: null })
        mocks.getAuthUser.mockResolvedValue(null)
        database({ workspace_invitations: [pendingInvite()] })

        await expect(acceptInvitationAction('tok')).resolves.toEqual({ ok: false, error: 'You must be signed in to accept an invitation.', code: 'signInToAcceptInvitation' })
    })

    it('adds the membership, closes the invitation and makes the workspace active', async () => {
        signedInAs('new@acme.test')
        const db = database({ workspace_invitations: [pendingInvite()] })

        await expect(acceptInvitationAction('tok')).resolves.toEqual({ ok: true, workspaceId: WORKSPACE_ID })

        expect(db.writes('workspace_members')).toEqual([{ method: 'insert', payload: { user_id: ME, workspace_id: WORKSPACE_ID, role: 'member', box_scope: 'all' }, filters: [] }])
        expect(db.writes('workspace_invitations')[0].payload).toMatchObject({ status: 'accepted' })
        expect(db.writes('users')[0]).toMatchObject({ payload: { workspace_id: WORKSPACE_ID }, filters: [{ method: 'eq', args: ['id', ME] }] })
    })

    it('joins with the role the invitation carries', async () => {
        signedInAs('new@acme.test')
        const db = database({ workspace_invitations: [pendingInvite({ role: 'admin' })] })

        await expect(acceptInvitationAction('tok')).resolves.toEqual({ ok: true, workspaceId: WORKSPACE_ID })
        expect(db.writes('workspace_members')[0].payload).toMatchObject({ role: 'admin' })
    })

    it('makes an ordinary member of someone who was there as staff', async () => {
        signedInAs('new@acme.test')
        const db = database({ workspace_invitations: [pendingInvite()], workspace_members: [{ ...member(ME), organization_staff: true }] })

        await expect(acceptInvitationAction('tok')).resolves.toEqual({ ok: true, workspaceId: WORKSPACE_ID })
        expect(db.writes('workspace_members')).toEqual([{ method: 'update', payload: { role: 'member', box_scope: 'all', organization_staff: false }, filters: [expect.objectContaining({ args: ['user_id', ME] }), expect.objectContaining({ args: ['workspace_id', WORKSPACE_ID] })] }])
    })

    it('joins as a member with the scope the invitation carries', async () => {
        signedInAs('new@acme.test')
        const db = database({ workspace_invitations: [pendingInvite({ box_scope: 'assigned' })] })

        await expect(acceptInvitationAction('tok')).resolves.toEqual({ ok: true, workspaceId: WORKSPACE_ID })

        expect(db.writes('workspace_members')[0].payload).toEqual({ user_id: ME, workspace_id: WORKSPACE_ID, role: 'member', box_scope: 'assigned' })
    })

    it('accepts again without a second membership for someone already in the workspace', async () => {
        signedInAs('new@acme.test')
        const db = database({ workspace_invitations: [pendingInvite()], workspace_members: [member(ME)] })

        await expect(acceptInvitationAction('tok')).resolves.toEqual({ ok: true, workspaceId: WORKSPACE_ID })

        expect(db.writes('workspace_members')).toHaveLength(0)
        expect(db.writes('users')[0].payload).toEqual({ workspace_id: WORKSPACE_ID })
    })

    it('claims the invitation only while it is still pending', async () => {
        signedInAs('new@acme.test')
        const db = database({ workspace_invitations: [pendingInvite()] })

        await acceptInvitationAction('tok')

        const [claim] = db.chainsOn('workspace_invitations').filter(chain => writeMethodOf(chain))
        expect(claim.filter(call => call.method === 'eq').map(call => call.args)).toEqual([
            ['id', 'invite-1'],
            ['status', 'pending'],
        ])
    })

    it('lets only one tab through when another already claimed the invitation', async () => {
        signedInAs('new@acme.test')
        const rows = { workspace_invitations: [pendingInvite()] }
        const read = tableResolver(rows)
        const db = fakeSupabase((table, calls) => (table === 'workspace_invitations' && writeMethodOf(calls) === 'update' ? { data: null } : read(table, calls)))
        withServiceRole(db)

        await expect(acceptInvitationAction('tok')).resolves.toEqual({ ok: false, error: 'This invitation is no longer valid.', code: 'invitationInvalid' })
        expect(db.writes('workspace_members')).toHaveLength(0)
        expect(db.writes('users')).toHaveLength(0)
    })

    it('re-checks the seat limit at acceptance and hands the invitation back when the workspace is full', async () => {
        signedInAs('new@acme.test')
        const db = database({ workspace_invitations: [pendingInvite()], workspaces: [{ id: WORKSPACE_ID, max_seats: 2 }], workspace_members: [member('user-1'), member('user-2')] })

        await expect(acceptInvitationAction('tok')).resolves.toEqual({ ok: false, error: 'This workspace has no seat left. Ask an admin to free one.', code: 'noSeatLeft' })

        expect(db.writes('workspace_members')).toHaveLength(0)
        expect(db.writes('users')).toHaveLength(0)
        const [claim, release] = db.writes('workspace_invitations')
        expect(claim.payload).toMatchObject({ status: 'accepted' })
        expect(release.payload).toEqual({ status: 'pending', accepted_at: null })
        expect(release.filters.map(call => call.args)).toEqual([
            ['id', 'invite-1'],
            ['status', 'accepted'],
        ])
    })

    it('joins while a seat is left', async () => {
        signedInAs('new@acme.test')
        const db = database({ workspace_invitations: [pendingInvite()], workspaces: [{ id: WORKSPACE_ID, max_seats: 2 }], workspace_members: [member('user-1')] })

        await expect(acceptInvitationAction('tok')).resolves.toEqual({ ok: true, workspaceId: WORKSPACE_ID })
        expect(db.writes('workspace_members')).toHaveLength(1)
        expect(db.writes('workspace_invitations')).toHaveLength(1)
    })

    it('lets a member already in a full workspace accept without taking a seat', async () => {
        signedInAs('new@acme.test')
        const db = database({ workspace_invitations: [pendingInvite()], workspaces: [{ id: WORKSPACE_ID, max_seats: 1 }], workspace_members: [member(ME)] })

        await expect(acceptInvitationAction('tok')).resolves.toEqual({ ok: true, workspaceId: WORKSPACE_ID })
        expect(db.writes('workspace_members')).toHaveLength(0)
    })
})

describe('joinedWorkspaceForInvitationAction', () => {
    function signedInAs(email: string, identities: Row[] = []) {
        mocks.getServerSession.mockResolvedValue({ user: { id: ME, workspace_id: WORKSPACE_ID }, session: { id: ME, email } })
        mocks.getAuthUser.mockResolvedValue({ id: ME, email, identities })
    }

    const acceptedInvite = (overrides: Row = {}) => pendingInvite({ status: 'accepted', ...overrides })

    it('lets in the member the accepted invitation was meant for, whatever the case of the email', async () => {
        signedInAs('NEW@acme.test')
        const db = database({ workspace_invitations: [acceptedInvite()], workspace_members: [member(ME)] })

        await expect(joinedWorkspaceForInvitationAction('tok')).resolves.toBe(WORKSPACE_ID)
        expect(db.chains.filter(chain => writeMethodOf(chain))).toHaveLength(0)
    })

    it('lets in the member who accepted through a linked Google account', async () => {
        signedInAs('primary@acme.test', [linkedIdentity('new@acme.test')])
        database({ workspace_invitations: [acceptedInvite()], workspace_members: [member(ME)] })

        await expect(joinedWorkspaceForInvitationAction('tok')).resolves.toBe(WORKSPACE_ID)
    })

    it('keeps a revoked invitation closed', async () => {
        signedInAs('new@acme.test')
        database({ workspace_invitations: [pendingInvite({ status: 'revoked' })], workspace_members: [member(ME)] })

        await expect(joinedWorkspaceForInvitationAction('tok')).resolves.toBeNull()
    })

    it('keeps the invitation closed to a member the owner removed since', async () => {
        signedInAs('new@acme.test')
        database({ workspace_invitations: [acceptedInvite()], workspace_members: [] })

        await expect(joinedWorkspaceForInvitationAction('tok')).resolves.toBeNull()
    })

    it('keeps the invitation closed to another account', async () => {
        signedInAs('someone@else.test')
        database({ workspace_invitations: [acceptedInvite()], workspace_members: [member(ME)] })

        await expect(joinedWorkspaceForInvitationAction('tok')).resolves.toBeNull()
    })

    it('keeps the invitation closed to a visitor who is not signed in', async () => {
        mocks.getServerSession.mockResolvedValue({ user: null, session: null })
        mocks.getAuthUser.mockResolvedValue(null)
        database({ workspace_invitations: [acceptedInvite()], workspace_members: [member(ME)] })

        await expect(joinedWorkspaceForInvitationAction('tok')).resolves.toBeNull()
    })
})

describe('an invitation and the host it is opened on', () => {
    const MANAGED = { id: WORKSPACE_ID, name: 'Acme', organization_id: 'org-n', max_seats: null }

    it('is shown on its organization’s address and accepted there', async () => {
        mocks.scope = { organizationId: 'org-n' }
        mocks.getAuthUser.mockResolvedValue({ id: ME, email: 'new@acme.test', identities: [] })
        database({ workspace_invitations: [pendingInvite()], workspaces: [MANAGED] })
        await expect(loadInvitationAction('tok')).resolves.toEqual({ status: 'ok', email: 'new@acme.test', workspaceName: 'Acme' })
        await expect(acceptInvitationAction('tok')).resolves.toEqual({ ok: true, workspaceId: WORKSPACE_ID })
    })

    it('sends someone who opens it on Rerun’s address to the organization’s', async () => {
        mocks.scope = { organizationId: null }
        database({ workspace_invitations: [pendingInvite()], workspaces: [MANAGED] })
        await expect(loadInvitationAction('tok')).resolves.toEqual({ status: 'elsewhere', url: `https://nordlys.rerun.work#${WORKSPACE_ID}/invite/tok` })
    })

    it('does not exist on another organization’s address, nor for a workspace of Rerun’s, and changes nothing', async () => {
        mocks.getAuthUser.mockResolvedValue({ id: ME, email: 'new@acme.test', identities: [] })
        for (const [scope, workspaces] of [
            [{ organizationId: 'org-h' }, [MANAGED]],
            [{ organizationId: 'org-n' }, [{ ...MANAGED, organization_id: null }]],
        ] as const) {
            mocks.scope = scope
            const db = database({ workspace_invitations: [pendingInvite()], workspaces: [...workspaces] })
            await expect(loadInvitationAction('tok')).resolves.toEqual({ status: 'not_found' })
            await expect(acceptInvitationAction('tok')).resolves.toMatchObject({ ok: false, code: 'invitationNotFound' })
            expect(db.chains.filter(chain => writeMethodOf(chain))).toHaveLength(0)
        }
    })

    it('is accepted by an account whose first workspace this is, with no session workspace', async () => {
        mocks.scope = { organizationId: 'org-n' }
        mocks.getServerSession.mockResolvedValue({ user: null, session: { id: ME } })
        mocks.getAuthUser.mockResolvedValue({ id: ME, email: 'new@acme.test', identities: [] })
        database({ workspace_invitations: [pendingInvite()], workspaces: [MANAGED] })
        await expect(acceptInvitationAction('tok')).resolves.toEqual({ ok: true, workspaceId: WORKSPACE_ID })
    })
})

describe('an invitation link whose token is not a string', () => {
    const NOT_STRINGS: unknown[] = [{ like: 't%' }, { gte: 't', lt: 'u' }, { neq: '' }, ['tok']]

    it('is read as a link that does not exist, before any lookup', async () => {
        mocks.getAuthUser.mockResolvedValue({ id: ME, email: 'new@acme.test', identities: [] })
        for (const token of NOT_STRINGS) {
            const db = database({ workspace_invitations: [pendingInvite(), pendingInvite({ id: 'accepted', token: 'tok-2', status: 'accepted' })], workspace_members: [member(ME)] })

            await expect(loadInvitationAction(token as string)).resolves.toEqual({ status: 'not_found' })
            await expect(joinedWorkspaceForInvitationAction(token as string)).resolves.toBeNull()
            await expect(acceptInvitationAction(token as string)).resolves.toMatchObject({ ok: false, code: 'invitationNotFound' })
            expect(db.chainsOn('workspace_invitations')).toHaveLength(0)
        }
    })

    it('still opens with the token of the email', async () => {
        mocks.getAuthUser.mockResolvedValue({ id: ME, email: 'new@acme.test', identities: [] })
        database({ workspace_invitations: [pendingInvite()], workspaces: [{ id: WORKSPACE_ID, name: 'Acme', organization_id: null, max_seats: null }] })

        await expect(loadInvitationAction('tok')).resolves.toEqual({ status: 'ok', email: 'new@acme.test', workspaceName: 'Acme' })
    })
})
