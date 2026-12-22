import { acceptInvitationAction } from '@/app/api/_actions/members.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

const STATUS_OF_CODE: Record<string, number> = {
    invitationForEmail: 403,
    invitationNotFound: 404,
    invitationInvalid: 409,
    noSeatLeft: 409,
    invitationExpired: 410,
}

// An invitation's link opened on the phone, accepted as the web's invitation page accepts it, by
// whoever is signed in: the workspace it joins may be their first.
export const POST = apiRoute(mobileApi.acceptInvitation, { auth: 'user' }, async ({ params }) => {
    const accepted = await acceptInvitationAction(params.token)
    if (!accepted.ok) throw new ApiError((accepted.code && STATUS_OF_CODE[accepted.code]) ?? 503, accepted)
    return { workspaceId: accepted.workspaceId }
})
