import 'server-only'
import type { Brand } from '@rerun/contracts'
import type { User } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'
import { sendOrganizationTeamInviteEmail } from '@/app/api/_services/email.service'
import { INVITE_TTL_MS, isEmailAddress, resolveMemberIdentities } from '@/app/api/_services/members.service'
import { readOrganization, toOrganizationRole, type OrganizationContext, type OrganizationRole } from '@/ee/services/organization-context.service'
import { revokeOrganizationApiKeysOf } from '@/ee/services/organization-api-keys.service'
import { brandOfOrganization } from '@/ee/services/organization-brand.service'
import { removeStaff } from '@/ee/services/organization-staff.service'
import { ownsEmail } from '@/lib/auth/account-emails'
import { hostOrganizationId } from '@/lib/brand/request-site'
import { brandAppUrl } from '@/lib/brand/urls'
import { AppError } from '@/lib/i18n/action-error'
import { recipientLocale } from '@/lib/i18n/recipient-locale'
import { randomUuid } from '@/lib/random-uuid'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectCount, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { ORGANIZATIONS_ENABLED } from '@rerun/cloud/organizations'
import { EMAIL_DELIVERY } from '@rerun/cloud/email'
import { after } from 'next/server'

type InvitationInsert = Database['public']['Tables']['organization_invitations']['Insert']
type InvitationUpdate = Database['public']['Tables']['organization_invitations']['Update']
type MemberInsert = Database['public']['Tables']['organization_members']['Insert']
type MemberUpdate = Database['public']['Tables']['organization_members']['Update']

const UNIQUE_VIOLATION = '23505'
const INVITATION_COLUMNS = ['id', 'organization_id', 'email', 'role', 'status', 'expires_at', 'invited_by'] as const

export type TeamMember = { userId: string; email: string | null; name: string | null; avatarUrl: string | null; role: OrganizationRole; joinedAt: string }
export type TeamInvitation = { id: string; email: string; role: OrganizationRole; createdAt: string; expiresAt: string; invitedBy: string | null }
export type OrganizationTeam = { members: TeamMember[]; invitations: TeamInvitation[]; currentUserId: string; currentRole: OrganizationRole }

export async function listOrganizationTeam({ supabase, organization, userId, role }: OrganizationContext): Promise<OrganizationTeam> {
    const [{ data: memberRows, error }, { data: inviteRows, error: inviteError }] = await Promise.all([
        selectAll(supabase, 'organization_members', ['user_id', 'role', 'created_at'] as const, { organization_id: organization.id }, { column: 'created_at', ascending: true }),
        selectAll(supabase, 'organization_invitations', ['id', 'email', 'role', 'created_at', 'expires_at', 'invited_by'] as const, { organization_id: organization.id, status: 'pending' }, { column: 'created_at', ascending: true }),
    ])
    if (error ?? inviteError) throw new Error((error ?? inviteError)?.message)
    const rows = memberRows ?? []
    const invites = inviteRows ?? []
    const inviters = invites.flatMap(row => (row.invited_by ? [row.invited_by] : []))
    const identities = await resolveMemberIdentities(supabase, [...new Set([...rows.map(row => row.user_id), ...inviters])])
    const nameOf = (id: string | null) => (id ? (identities.get(id)?.name ?? identities.get(id)?.email ?? null) : null)
    return {
        members: rows.map(row => {
            const identity = identities.get(row.user_id)
            return { userId: row.user_id, email: identity?.email ?? null, name: identity?.name ?? null, avatarUrl: identity?.avatarUrl ?? null, role: toOrganizationRole(row.role), joinedAt: row.created_at }
        }),
        invitations: invites.map(row => ({ id: row.id, email: row.email, role: toOrganizationRole(row.role), createdAt: row.created_at, expiresAt: row.expires_at, invitedBy: nameOf(row.invited_by) })),
        currentUserId: userId,
        currentRole: role,
    }
}

const teamInvitationPath = (token: string) => `/organization/invite/${token}`

// One invitation, or the pending one for that address, sent again with its new role and a full
// delay. `inviteUrl` comes back where no email leaves.
export async function inviteTeamMember(ctx: OrganizationContext, rawEmail: string, role: OrganizationRole): Promise<{ inviteUrl?: string }> {
    const { supabase, organization } = ctx
    const email = rawEmail.trim().toLowerCase()
    if (!isEmailAddress(email)) throw new AppError('invalidEmailShort')

    const { data: memberRows, error } = await selectAll(supabase, 'organization_members', ['user_id'] as const, { organization_id: organization.id })
    if (error) throw new Error(error.message)
    const identities = await resolveMemberIdentities(supabase, memberRows.map(row => row.user_id))
    if ([...identities.values()].some(identity => identity.email === email)) throw new AppError('alreadyTeamMember')

    const token = (await renewPending(ctx, email, role)) ?? (await insertInvitation(ctx, email, role))
    return mailInvitation(ctx, email, token)
}

// The link already sent keeps working, for a full delay again: the person may open either email.
export async function resendTeamInvitation(ctx: OrganizationContext, invitationId: string): Promise<{ inviteUrl?: string }> {
    const { data, error } = await ctx.supabase
        .from('organization_invitations')
        .update<InvitationUpdate>({ expires_at: inviteDeadline(), invited_by: ctx.userId })
        .eq('id', invitationId)
        .eq('organization_id', ctx.organization.id)
        .eq('status', 'pending')
        .select('email, token')
        .maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) throw new AppError('invitationNotFound')
    return mailInvitation(ctx, data.email, data.token)
}

async function mailInvitation({ supabase, organization, userId, userEmail }: OrganizationContext, email: string, token: string): Promise<{ inviteUrl?: string }> {
    const [brand, locale, inviterName] = await Promise.all([brandOfOrganization(supabase, organization), recipientLocale(supabase, userId, null), inviterNameOf(supabase, userId)])
    const inviteUrl = `${brandAppUrl(brand)}${teamInvitationPath(token)}`
    after(() => sendOrganizationTeamInviteEmail({ to: email, organizationName: organization.name, inviterName: inviterName ?? userEmail ?? undefined, inviteUrl, locale, brand }))
    return EMAIL_DELIVERY ? {} : { inviteUrl }
}

async function inviterNameOf(supabase: OrganizationContext['supabase'], userId: string | null): Promise<string | null> {
    if (!userId) return null
    const identity = (await resolveMemberIdentities(supabase, [userId])).get(userId)
    return identity?.name ?? identity?.email ?? null
}

const inviteDeadline = () => new Date(Date.now() + INVITE_TTL_MS).toISOString()

async function renewPending({ supabase, organization, userId }: OrganizationContext, email: string, role: OrganizationRole): Promise<string | null> {
    const { data, error } = await supabase
        .from('organization_invitations')
        .update<InvitationUpdate>({ role, expires_at: inviteDeadline(), invited_by: userId })
        .eq('organization_id', organization.id)
        .eq('email', email)
        .eq('status', 'pending')
        .select('token')
        .maybeSingle()
    if (error) throw new Error(error.message)
    return data?.token ?? null
}

async function insertInvitation(ctx: OrganizationContext, email: string, role: OrganizationRole): Promise<string> {
    const token = randomUuid()
    const { error } = await ctx.supabase.from('organization_invitations').insert<InvitationInsert>({ organization_id: ctx.organization.id, email, role, token, invited_by: ctx.userId, expires_at: inviteDeadline() })
    if (!error) return token
    // Two tabs inviting the same person: the second takes the first's invitation.
    const raced = error.code === UNIQUE_VIOLATION ? await renewPending(ctx, email, role) : null
    if (!raced) throw new Error(error.message)
    return raced
}

export async function revokeTeamInvitation({ supabase, organization }: OrganizationContext, invitationId: string): Promise<void> {
    const { data, error } = await supabase
        .from('organization_invitations')
        .update<InvitationUpdate>({ status: 'revoked' })
        .eq('id', invitationId)
        .eq('organization_id', organization.id)
        .eq('status', 'pending')
        .select('id')
    if (error) throw new Error(error.message)
    if (!data?.length) throw new AppError('invitationNotFound')
}

async function roleInTeam({ supabase, organization }: OrganizationContext, userId: string): Promise<OrganizationRole> {
    const { data, error } = await selectMaybeSingle(supabase, 'organization_members', ['role'] as const, { organization_id: organization.id, user_id: userId })
    if (error) throw new Error(error.message)
    if (!data) throw new AppError('teamMemberNotFound')
    return toOrganizationRole(data.role)
}

async function writeRole({ supabase, organization }: OrganizationContext, userId: string, role: OrganizationRole): Promise<void> {
    const { error } = await supabase.from('organization_members').update<MemberUpdate>({ role }).eq('organization_id', organization.id).eq('user_id', userId)
    if (error) throw new Error(error.message)
}

async function countOwners({ supabase, organization }: OrganizationContext): Promise<number> {
    const { data, error } = await selectCount(supabase, 'organization_members', { organization_id: organization.id, role: 'owner' })
    if (error || data === null) throw new Error(error?.message ?? 'Could not count the owners')
    return data
}

// Two owners stepping down at the same time both see the other, so the owners are counted again once
// the demotion is written: the one who finds none left takes the role back.
async function demoteKeepingAnOwner(ctx: OrganizationContext, userId: string): Promise<void> {
    if ((await countOwners(ctx)) <= 1) throw new AppError('organizationNeedsOwner')
    await writeRole(ctx, userId, 'admin')
    if ((await countOwners(ctx)) > 0) return
    await writeRole(ctx, userId, 'owner')
    throw new AppError('organizationNeedsOwner')
}

export async function setTeamMemberRole(ctx: OrganizationContext, userId: string, role: OrganizationRole): Promise<void> {
    const current = await roleInTeam(ctx, userId)
    if (current === role) return
    if (role === 'admin') await demoteKeepingAnOwner(ctx, userId)
    else await writeRole(ctx, userId, role)
}

// An owner is demoted before being removed, which is what keeps one. Out of the clients' workspaces
// while still on the team: a failure there leaves someone the console still lists, to be removed again.
// Then off the team, and out once more of what they opened in between.
export async function removeTeamMember(ctx: OrganizationContext, userId: string): Promise<void> {
    if ((await roleInTeam(ctx, userId)) === 'owner') await demoteKeepingAnOwner(ctx, userId)
    await revokeOrganizationApiKeysOf(ctx.supabase, ctx.organization.id, userId)
    await removeStaff(ctx.supabase, ctx.organization.id, userId)
    const { error } = await ctx.supabase.from('organization_members').delete().eq('organization_id', ctx.organization.id).eq('user_id', userId)
    if (error) throw new Error(error.message)
    await removeStaff(ctx.supabase, ctx.organization.id, userId)
}

// On an organization's address, another one's invitation answers like one that does not exist.
async function readInvitation(token: string) {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'organization_invitations', INVITATION_COLUMNS, { token })
    if (error) throw new Error(error.message)
    const here = await hostOrganizationId()
    return data && (here === null || here === data.organization_id) ? data : null
}

type InvitationHost = { organizationName: string; brand: Brand; inviter: string | null }

export type TeamInvitationView =
    | { status: 'notFound' }
    | { status: 'joined' }
    | ({ status: 'used' | 'expired' | 'suspended' } & InvitationHost)
    | ({ status: 'signedOut' | 'otherAccount' | 'ready'; email: string; role: OrganizationRole } & InvitationHost)

// What the person holding the link may do with it, read without changing anything: a mail scanner opens
// every link of an email.
export async function viewTeamInvitation(token: string, account: User | null): Promise<TeamInvitationView> {
    const invite = ORGANIZATIONS_ENABLED ? await readInvitation(token) : null
    if (!invite) return { status: 'notFound' }
    const expired = new Date(invite.expires_at).getTime() < Date.now()
    if ((invite.status !== 'pending' || expired) && account && (await isInTeam(invite.organization_id, account.id))) return { status: 'joined' }

    const supabase = createServiceRoleClient()
    const { data: organization } = await readOrganization(supabase, invite.organization_id)
    if (!organization) return { status: 'notFound' }
    const [brand, inviter] = await Promise.all([brandOfOrganization(supabase, organization), inviterNameOf(supabase, invite.invited_by)])
    const host = { organizationName: organization.name, brand, inviter }
    if (invite.status !== 'pending') return { status: 'used', ...host }
    if (expired) return { status: 'expired', ...host }
    if (organization.status !== 'active') return { status: 'suspended', ...host }

    const offer = { email: invite.email, role: toOrganizationRole(invite.role), ...host }
    if (!account?.email) return { status: 'signedOut', ...offer }
    return { status: ownsEmail(account, invite.email) ? 'ready' : 'otherAccount', ...offer }
}

// `account` as the auth server holds it, whose linked addresses count too.
export async function acceptTeamInvitation(account: User, token: string): Promise<{ organizationId: string }> {
    const supabase = createServiceRoleClient()
    const invite = ORGANIZATIONS_ENABLED ? await readInvitation(token) : null
    if (!invite) throw new AppError('invitationNotFound')
    if (!ownsEmail(account, invite.email)) throw new AppError('invitationForEmail', { email: invite.email })
    if (invite.status === 'accepted' && (await isInTeam(invite.organization_id, account.id))) return { organizationId: invite.organization_id }
    if (invite.status !== 'pending') throw new AppError('invitationInvalid')
    if (new Date(invite.expires_at).getTime() < Date.now()) throw new AppError('invitationExpired')
    const { data: organization } = await readOrganization(supabase, invite.organization_id)
    if (organization?.status !== 'active') throw new AppError('organizationSuspended')

    // Claimed before the row is written: of two tabs, or of an acceptance and a revocation, one wins.
    const { data: claimed, error } = await supabase
        .from('organization_invitations')
        .update<InvitationUpdate>({ status: 'accepted', accepted_at: new Date().toISOString() })
        .eq('id', invite.id)
        .eq('status', 'pending')
        .select('role')
        .maybeSingle()
    if (error) throw new Error(error.message)
    if (!claimed) throw new AppError('invitationInvalid')

    const { error: memberError } = await supabase
        .from('organization_members')
        .upsert<MemberInsert>({ organization_id: invite.organization_id, user_id: account.id, role: claimed.role }, { onConflict: 'organization_id,user_id', ignoreDuplicates: true })
    if (memberError) {
        await supabase.from('organization_invitations').update<InvitationUpdate>({ status: 'pending', accepted_at: null }).eq('id', invite.id).eq('status', 'accepted')
        throw new Error(memberError.message)
    }
    return { organizationId: invite.organization_id }
}

export async function isInTeam(organizationId: string, userId: string): Promise<boolean> {
    const { data } = await selectMaybeSingle(createServiceRoleClient(), 'organization_members', ['user_id'] as const, { organization_id: organizationId, user_id: userId })
    return data !== null
}
