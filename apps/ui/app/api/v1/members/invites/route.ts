import { inviteToWorkspaceAction } from '@/app/api/_actions/members.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// One address invited from the phone's team question, the web's own invitation. Refused, it says why:
// already in, no seat left (409), not an address (400), out of the person's rights (403).
function statusOf(code: string | undefined): number {
    if (code === 'alreadyMember' || code === 'seatLimit') return 409
    if (code === 'invalidEmailShort') return 400
    if (code === 'sendInvitationFailed') return 503
    return 403
}

export const POST = apiRoute(mobileApi.inviteMember, { auth: { permission: 'members.invite' } }, async ({ body }) => {
    const invited = await inviteToWorkspaceAction(body.email)
    if (!invited.ok) throw new ApiError(statusOf(invited.code), invited)
    return { inviteUrl: invited.inviteUrl ?? null }
})
