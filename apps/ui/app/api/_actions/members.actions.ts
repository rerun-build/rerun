'use server'

import { refuseManagedWorkspace } from '@/app/api/_auth/managed-workspace'
import { requireWorkspaceContext, type BoxScope, type WorkspaceRole } from '@/app/api/_auth/ownership'
import { MissingPermissionError } from '@/app/api/_auth/access'
import { contextCan, requirePermission } from '@/app/api/_auth/permissions'
import type { Database } from '@/app/api/database.types'
import { INVITATION_COLUMNS, takeInvitation } from '@/app/api/_services/invitation.service'
import { listMentionMembers } from '@/app/api/_services/mention.service'
import { givableRole, resolveWorkspaceRole } from '@/app/api/_services/roles.service'
import { roleLabelOf } from '@/lib/auth/role-permissions'
import { changeMemberBoxScope, inviteMember, isAdminMember, listMemberProfiles, listMembersAndInvites, removeMember, revokeInvitation, type InviteEntry, type MemberEntry } from '@/app/api/_services/members.service'
import { ownsEmail } from '@/lib/auth/account-emails'
import { requestHostScope } from '@/lib/brand/host-scope'
import { workspaceAppUrl } from '@/lib/brand/workspace'
import { opensOnHost } from '@/lib/workspace/host-workspace'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { getAuthUser } from '@/supabase/session/getServerSession'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { legacyRoleOf, linkTokenSchema, type MemberProfile, type MentionMember } from '@rerun/contracts'

import { failure, failureOf, type ErrorCode } from '@/lib/i18n/action-error'
import type { ActionResult } from './space.actions'

export type WorkspaceMember = MemberEntry
export type WorkspaceInviteRow = Omit<InviteEntry, 'role'>

const MEMBERS_ADMIN_ONLY = 'adminOnlyMembers' satisfies ErrorCode

// Who signs a message in a conversation. Names and photos live in the auth records, which
// no member can read from the browser.
export async function listMemberProfilesAction(): Promise<MemberProfile[]> {
    return listMemberProfiles(await requireWorkspaceContext())
}

// The teammates a conversation of this coworker can mention.
export async function listMentionMembersAction(agentId: string): Promise<MentionMember[]> {
    return listMentionMembers(await requireWorkspaceContext(), agentId)
}

export async function listWorkspaceMembersAction(): Promise<ActionResult<{ members: WorkspaceMember[]; invites: WorkspaceInviteRow[]; currentUserId: string; currentRole: WorkspaceRole }>> {
    try {
        const { userId, role, workspace, supabase } = await requireWorkspaceContext()

        const { members, invites } = await listMembersAndInvites(supabase, workspace.id)
        return { ok: true, members, invites, currentUserId: userId, currentRole: role }
    } catch (err) {
        return failureOf(err, 'loadMembersFailed')
    }
}

// `roleId`: the role the person gets once in, Member when none is named. One the inviter could not
// give is refused, Member included. With none named, an invitation already pending keeps its own.
export async function inviteToWorkspaceAction(rawEmail: string, rawBoxScope: BoxScope = 'all', roleId?: string): Promise<ActionResult<{ inviteUrl?: string }>> {
    try {
        const ctx = await requirePermission('members.invite', MEMBERS_ADMIN_ONLY)
        const { userId, userEmail, organizationStaff, workspace, supabase } = ctx
        const named = roleId || undefined
        const chosenId = named ?? (await resolveWorkspaceRole(supabase, workspace.id, 'member'))?.id
        const role = chosenId ? await givableRole(ctx, chosenId) : null
        if (chosenId && !role) return failure('missingPermission')
        const result = await inviteMember({ supabase, workspace, invitedBy: { userId, email: organizationStaff ? null : userEmail } }, rawEmail, rawBoxScope, role && named ? legacyRoleOf(role.kind) : undefined, role ? { roleId: role.id, roleLabel: roleLabelOf(role), asDefault: !named } : {})
        if (result.ok) return result
        return 'code' in result ? failure(result.code) : result
    } catch (err) {
        return failureOf(err, 'sendInvitationFailed')
    }
}

export async function revokeInvitationAction(invitationId: string): Promise<ActionResult> {
    try {
        // Withdrawing an invitation stays open when the organization stops new ones.
        const ctx = await requireWorkspaceContext()
        if (!contextCan(ctx, 'members.invite')) throw new MissingPermissionError('members.invite', MEMBERS_ADMIN_ONLY)
        const { userId, workspace, supabase } = ctx
        return await revokeInvitation(supabase, workspace.id, invitationId, { kind: 'member', userId })
    } catch (err) {
        return failureOf(err, 'revokeInvitationFailed')
    }
}

export async function removeMemberAction(targetUserId: string): Promise<ActionResult> {
    try {
        const { userId, workspace, supabase } = await requirePermission('members.manage', MEMBERS_ADMIN_ONLY)
        // Someone an organization brought in often has no other workspace: it lets them go from its
        // console, where one of their own is opened for them.
        refuseManagedWorkspace(workspace)
        if (targetUserId === userId) return failure('cannotRemoveSelf')
        // Only an Admin takes an Admin out, as only an Admin takes the role away.
        const [targetIsAdmin, callerIsAdmin] = await Promise.all([isAdminMember(supabase, workspace.id, targetUserId), isAdminMember(supabase, workspace.id, userId)])
        if (targetIsAdmin && !callerIsAdmin) return failure('adminOnlyAdminRole')
        return await removeMember(supabase, workspace.id, targetUserId, { openOne: false, by: { kind: 'member', userId } })
    } catch (err) {
        return failureOf(err, 'removeMemberFailed')
    }
}

// Whether a member uses every Box open to the workspace or only the ones named to them. An admin
// reaches every Box whatever the scope, so theirs is not changed.
export async function setMemberBoxScopeAction(targetUserId: string, boxScope: BoxScope): Promise<ActionResult> {
    try {
        const { userId, workspace, supabase } = await requirePermission('members.manage', MEMBERS_ADMIN_ONLY)
        if (boxScope !== 'all' && boxScope !== 'assigned') return failure('unknownScope')

        return await changeMemberBoxScope(supabase, workspace.id, targetUserId, boxScope, { kind: 'member', userId })
    } catch (err) {
        return failureOf(err, 'changeMemberBoxesFailed')
    }
}

export type InvitationView =
    | { status: 'ok'; email: string; workspaceName: string }
    // It is joined at the address of the organization that runs the workspace.
    | { status: 'elsewhere'; url: string }
    | { status: 'not_found' }
    | { status: 'unavailable' }
    | { status: 'expired' }

export async function loadInvitationAction(token: string): Promise<InvitationView> {
    const parsed = linkTokenSchema.safeParse(token)
    if (!parsed.success) return { status: 'not_found' }
    const supabase = createServiceRoleClient()
    const { data: invite } = await selectMaybeSingle(supabase, 'workspace_invitations', ['email', 'status', 'expires_at', 'workspace_id'] as const, { token: parsed.data })
    if (!invite) return { status: 'not_found' }

    const [scope, { data: workspace }] = await Promise.all([requestHostScope(), selectMaybeSingle(supabase, 'workspaces', ['name', 'organization_id'] as const, { id: invite.workspace_id })])
    if (!opensOnHost(scope, workspace?.organization_id ?? null)) {
        if (scope?.organizationId) return { status: 'not_found' }
        return { status: 'elsewhere', url: `${await workspaceAppUrl(invite.workspace_id)}/invite/${encodeURIComponent(parsed.data)}` }
    }

    if (invite.status !== 'pending') return { status: 'unavailable' }
    if (new Date(invite.expires_at).getTime() < Date.now()) return { status: 'expired' }
    return { status: 'ok', email: invite.email, workspaceName: workspace?.name ?? 'a workspace' }
}

// The page is rendered again after the one that accepted (a refresh racing the sign-in navigation,
// a reload): whoever it was meant for, already a member, is let in rather than told it was used.
export async function joinedWorkspaceForInvitationAction(token: string): Promise<number | null> {
    const parsed = linkTokenSchema.safeParse(token)
    if (!parsed.success) return null
    const account = await getAuthUser()
    if (!account?.email) return null

    const supabase = createServiceRoleClient()
    const { data: invite } = await selectMaybeSingle(supabase, 'workspace_invitations', ['workspace_id', 'email', 'status'] as const, { token: parsed.data })
    if (!invite || invite.status !== 'accepted') return null
    if (!ownsEmail(account, invite.email)) return null

    const { data: membership } = await selectMaybeSingle(supabase, 'workspace_members', ['user_id'] as const, { user_id: account.id, workspace_id: invite.workspace_id })
    return membership ? invite.workspace_id : null
}

// Whoever is signed in, with or without a workspace open: the one they join may be their first on this
// host.
export async function acceptInvitationAction(token: string): Promise<ActionResult<{ workspaceId: number }>> {
    const parsed = linkTokenSchema.safeParse(token)
    if (!parsed.success) return failure('invitationNotFound')
    const account = await getAuthUser()
    if (!account?.email) return failure('signInToAcceptInvitation')

    const supabase = createServiceRoleClient()
    const { data: invite } = await selectMaybeSingle(supabase, 'workspace_invitations', INVITATION_COLUMNS, { token: parsed.data })
    if (!invite) return failure('invitationNotFound')
    const scope = await requestHostScope()
    if (scope) {
        const { data: workspace } = await selectMaybeSingle(supabase, 'workspaces', ['organization_id'] as const, { id: invite.workspace_id })
        if (!opensOnHost(scope, workspace?.organization_id ?? null)) return failure('invitationNotFound')
    }
    if (invite.status !== 'pending') return failure('invitationInvalid')
    if (new Date(invite.expires_at).getTime() < Date.now()) return failure('invitationExpired')
    if (!ownsEmail(account, invite.email)) {
        return failure('invitationForEmail', { email: invite.email })
    }

    const taken = await takeInvitation(supabase, account.id, invite)
    if (!taken.ok) {
        if (taken.reason === 'failed') return { ok: false, error: taken.message }
        return failure(taken.reason === 'noSeat' ? 'noSeatLeft' : 'invitationInvalid')
    }

    await supabase.from('users').update<Database['public']['Tables']['users']['Update']>({ workspace_id: invite.workspace_id }).eq('id', account.id)

    return { ok: true, workspaceId: invite.workspace_id }
}
