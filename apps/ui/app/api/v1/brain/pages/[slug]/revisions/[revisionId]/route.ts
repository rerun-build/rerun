import { readBrainRevisionAction } from '@/app/api/_actions/brain.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.getBrainRevision, { auth: 'member' }, async ({ params }) => {
    const revision = await readBrainRevisionAction(params.slug, params.revisionId)
    if (!revision) throw new ApiError(404, 'Version not found')
    return revision
})
