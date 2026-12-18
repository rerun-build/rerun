import { setBrainPageMetaAction } from '@/app/api/_actions/brain.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The page's tags and its Box.
export const PATCH = apiRoute(mobileApi.setBrainPageMeta, { auth: 'member' }, async ({ params, body }) => {
    const filed = await setBrainPageMetaAction(params.slug, body)
    if (!filed.ok) throw new ApiError(503, filed)
    return filed.value
})
