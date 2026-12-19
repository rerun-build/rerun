import { listBrainSkillRevisionsAction } from '@/app/api/_actions/brain.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.listBrainSkillRevisions, { auth: 'member' }, async ({ params }) => {
    const revisions = await listBrainSkillRevisionsAction(params.slug)
    if (!revisions) throw new ApiError(404, 'Versions not found')
    return { revisions }
})
