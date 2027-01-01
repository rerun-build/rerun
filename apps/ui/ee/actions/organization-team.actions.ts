'use server'

import { linkTokenSchema } from '@rerun/contracts'
import { z } from 'zod'

import { AuthorizationError } from '@/app/api/_auth/errors'
import { requireActiveOrganization } from '@/ee/services/organization-context.service'
import { acceptTeamInvitation, resendTeamInvitation, viewTeamInvitation, type TeamInvitationView } from '@/ee/services/organization-team.service'
import type { ActionFailure } from '@/lib/i18n/action-error'
import { getAuthUser } from '@/supabase/session/getServerSession'

import { refused } from './console-refusal'

type Result<T = unknown> = ({ ok: true } & T) | ActionFailure

export async function resendOrganizationTeamInvitationAction(invitationId: string): Promise<Result<{ inviteUrl?: string }>> {
    try {
        const ctx = await requireActiveOrganization('owner')
        return { ok: true, ...(await resendTeamInvitation(ctx, z.guid().parse(invitationId))) }
    } catch (err) {
        return refused(err, 'sendInvitationFailed')
    }
}

// Whoever holds the link reads the name and the address it was sent to, like a workspace's invitation.
export async function loadOrganizationInvitationAction(token: string): Promise<TeamInvitationView> {
    const parsed = linkTokenSchema.safeParse(token)
    return parsed.success ? viewTeamInvitation(parsed.data, await getAuthUser()) : { status: 'notFound' }
}

export async function acceptOrganizationInvitationAction(token: string): Promise<Result<{ organizationId: string }>> {
    try {
        const account = await getAuthUser()
        if (!account?.email) throw new AuthorizationError('signInToAcceptInvitation')
        return { ok: true, ...(await acceptTeamInvitation(account, linkTokenSchema.parse(token))) }
    } catch (err) {
        return refused(err)
    }
}
