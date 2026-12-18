import { confirmBrainSectionsAction } from '@/app/api/_actions/brain.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// Sections read from the public web that someone at the company now vouches for.
export const POST = apiRoute(mobileApi.confirmBrainSections, { auth: 'member' }, async ({ params, body }) => {
    const confirmed = await confirmBrainSectionsAction(params.slug, body.headings)
    if (!confirmed.ok) throw new ApiError(503, confirmed)
    return confirmed.detail
})
