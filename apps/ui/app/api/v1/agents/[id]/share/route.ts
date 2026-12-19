import { CoworkerNumbersUnavailableError, CoworkerShareUnavailableError, readCoworkerShare, shareCoworker, unshareCoworker } from '@/app/api/_services/coworker-share.service'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

const unavailable = (err: unknown) => {
    if (err instanceof CoworkerShareUnavailableError) throw new ApiError(404, 'This coworker has no cards to share.')
    if (err instanceof CoworkerNumbersUnavailableError) throw new ApiError(503, 'The machine did not answer. Try again in a moment.')
    throw err
}

export const GET = apiRoute(mobileApi.getCoworkerShare, { auth: 'member' }, async ({ ctx, params }) => readCoworkerShare(ctx, params.id).catch(unavailable))

export const POST = apiRoute(mobileApi.shareCoworker, { auth: 'member' }, async ({ ctx, params }) => ({ link: await shareCoworker(ctx, params.id).catch(unavailable) }))

export const DELETE = apiRoute(mobileApi.unshareCoworker, { auth: 'member' }, async ({ ctx, params }) => {
    await unshareCoworker(ctx, params.id)
})
