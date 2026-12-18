import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { legacyRoleOf } from '@rerun/contracts'

import type { BoxScope, WorkspaceRole } from '@/app/api/_auth/ownership'
import { INVITE_TTL_MS, inviteMember, isLastAdmin, listMembersAndInvites, removeMember, revokeInvitation, setMemberRole, type InviteResult, type InviteEntry, type InviteScope, type MemberEntry } from '@/app/api/_services/members.service'
import { adminEditor, assignMemberRoleAs, listWorkspaceRoles, resolveWorkspaceRole, type WorkspaceRoleEntry } from '@/app/api/_services/roles.service'
import { roleLabelOf } from '@/lib/auth/role-permissions'
import { requireOrganizationWorkspace, type OrganizationContext } from '@/ee/services/organization-context.service'
import { toBoxScope } from '@/app/api/_auth/box-scope'
import { workspaceBrand } from '@/lib/brand/workspace'
import { brandAppUrl } from '@/lib/brand/urls'
import { AppError, failure, type ActionFailure } from '@/lib/i18n/action-error'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// The people of a client's workspace, managed by the organization that runs it.

type Change = { ok: true } | ActionFailure

// With the roles the workspace holds, which the console gives its people.
export async function listOrganizationWorkspaceMembers(ctx: OrganizationContext, workspaceId: number): Promise<{ members: MemberEntry[]; invites: InviteEntry[]; roles: WorkspaceRoleEntry[] }> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    const [people, roles] = await Promise.all([listMembersAndInvites(ctx.supabase, workspaceId), listWorkspaceRoles(ctx.supabase, workspaceId)])
    return { ...people, roles }
}

const BY_ORGANIZATION = { kind: 'organization' } as const

// A role the organization names: an id of the workspace's roles, the id of one of its own roles pushed
// there, or the legacy `admin` / `member`. The organization gives any of them, as the workspace's Admin.
export type RoleRef = string

const isLegacyRole = (role: RoleRef): role is WorkspaceRole => role === 'admin' || role === 'member'

// Invited in the brand's name: the client never reads who, in the team, sent it.
export async function inviteWithRole(ctx: OrganizationContext, workspace: InviteScope['workspace'], email: string, role: RoleRef, boxScope: BoxScope, { notify = true }: { notify?: boolean } = {}): Promise<InviteResult> {
    const scope: InviteScope = { supabase: ctx.supabase, workspace, invitedBy: { userId: ctx.userId, email: null }, auditBy: BY_ORGANIZATION }
    const chosen = await resolveWorkspaceRole(ctx.supabase, workspace.id, role)
    // The legacy value an API client sends back as it read it leaves a pending invitation's role alone.
    if (chosen) return inviteMember(scope, email, boxScope, legacyRoleOf(chosen.kind), { notify, roleId: chosen.id, roleLabel: roleLabelOf(chosen), asDefault: isLegacyRole(role) })
    // A workspace with no roles to read (a fixture: the database seeds every workspace) takes the legacy
    // value, which the database turns into its role.
    return isLegacyRole(role) ? inviteMember(scope, email, boxScope, role, { notify }) : failure('roleNotFound')
}

export async function inviteOrganizationWorkspaceMember(ctx: OrganizationContext, workspaceId: number, email: string, role: RoleRef, boxScope: BoxScope, options: { notify?: boolean } = {}): Promise<InviteResult> {
    return inviteWithRole(ctx, await requireOrganizationWorkspace(ctx, workspaceId), email, role, boxScope, options)
}

export async function revokeOrganizationWorkspaceInvitation(ctx: OrganizationContext, workspaceId: number, invitationId: string): Promise<Change> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    return revokeInvitation(ctx.supabase, workspaceId, invitationId, BY_ORGANIZATION)
}

const INVITATION_COLUMNS = ['id', 'email', 'token', 'role', 'role_id', 'box_scope'] as const

async function requirePendingInvitation({ supabase }: OrganizationContext, workspaceId: number, invitationId: string) {
    const { data, error } = await selectMaybeSingle(supabase, 'workspace_invitations', INVITATION_COLUMNS, { id: invitationId, workspace_id: workspaceId, status: 'pending' })
    if (error) throw new Error(error.message)
    if (!data) throw new AppError('invitationNotFound')
    return data
}

// The same invitation, its link and its role, for seven more days.
export async function resendOrganizationWorkspaceInvitation(ctx: OrganizationContext, workspaceId: number, invitationId: string, { notify = true }: { notify?: boolean } = {}): Promise<InviteResult> {
    const workspace = await requireOrganizationWorkspace(ctx, workspaceId)
    const invitation = await requirePendingInvitation(ctx, workspaceId, invitationId)
    const { error } = await ctx.supabase
        .from('workspace_invitations')
        .update<Database['public']['Tables']['workspace_invitations']['Update']>({ expires_at: new Date(Date.now() + INVITE_TTL_MS).toISOString() })
        .eq('id', invitationId)
        .eq('status', 'pending')
    if (error) throw new Error(error.message)
    return inviteWithRole(ctx, workspace, invitation.email, invitation.role_id ?? invitation.role, toBoxScope(invitation.box_scope), { notify })
}

const invitationUrl = async (workspaceId: number, token: string) => `${brandAppUrl(await workspaceBrand(workspaceId))}/invite/${token}`

// What its email carries, for the team to pass on another way. Only the person invited can use it.
export async function readOrganizationWorkspaceInvitationUrl(ctx: OrganizationContext, workspaceId: number, invitationId: string): Promise<string> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    return invitationUrl(workspaceId, (await requirePendingInvitation(ctx, workspaceId, invitationId)).token)
}

export async function pendingInvitationUrl({ supabase }: OrganizationContext, workspaceId: number, email: string): Promise<string | null> {
    const { data, error } = await selectMaybeSingle(supabase, 'workspace_invitations', ['token'] as const, { workspace_id: workspaceId, email: email.toLowerCase(), status: 'pending' })
    if (error) throw new Error(error.message)
    return data && invitationUrl(workspaceId, data.token)
}

// A client's person has no other workspace most of the time: one of their own is opened for them, so
// that their account outlives it.
export async function removeOrganizationWorkspaceMember(ctx: OrganizationContext, workspaceId: number, userId: string): Promise<Change> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    return removeMember(ctx.supabase, workspaceId, userId, { openOne: true, by: BY_ORGANIZATION })
}

export async function setOrganizationWorkspaceMemberRole(ctx: OrganizationContext, workspaceId: number, userId: string, role: RoleRef): Promise<Change> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    // The API reads every role but Admin as `member`: a legacy value written back as it was read
    // leaves a Viewer a Viewer, as it did before roles.
    if (isLegacyRole(role) && (await legacyRoleOfMember(ctx.supabase, workspaceId, userId)) === role) return { ok: true }
    const chosen = await resolveWorkspaceRole(ctx.supabase, workspaceId, role)
    if (!chosen) return isLegacyRole(role) ? setLegacyRole(ctx, workspaceId, userId, role) : failure('roleNotFound')
    return assignMemberRoleAs(adminEditor(ctx.supabase, workspaceId, BY_ORGANIZATION), userId, chosen.id)
}

async function legacyRoleOfMember(supabase: SupabaseClient<Database>, workspaceId: number, userId: string): Promise<WorkspaceRole | null> {
    const { data } = await selectMaybeSingle(supabase, 'workspace_members', ['role'] as const, { user_id: userId, workspace_id: workspaceId, organization_staff: false })
    return data?.role ?? null
}

// The legacy value, for a workspace with no roles to read (a fixture), as inviteWithRole takes it.
async function setLegacyRole({ supabase }: OrganizationContext, workspaceId: number, userId: string, role: WorkspaceRole): Promise<Change> {
    const current = await legacyRoleOfMember(supabase, workspaceId, userId)
    if (!current) return failure('userNotMember')
    if (current === role) return { ok: true }
    if (role === 'member' && (await isLastAdmin(supabase, workspaceId, userId))) return failure('needsAdmin')
    const { error } = await setMemberRole(supabase, workspaceId, userId, role)
    return error ? { ok: false, error } : { ok: true }
}
