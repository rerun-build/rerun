import { setBrainPageAccessAction } from '@/app/api/_actions/brain.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// Who reads the page: the whole workspace (null), or the members, Boxes and coworkers named.
export const PUT = apiRoute(mobileApi.setBrainPageAccess, { auth: 'member' }, async ({ params, body }) => {
    const set = await setBrainPageAccessAction(params.slug, body.access)
    if (!set.ok) throw new ApiError(400, set)
    return set.value
})
