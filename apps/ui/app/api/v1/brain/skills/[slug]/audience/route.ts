import { setBrainSkillAudienceAction } from '@/app/api/_actions/brain.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// Who uses the skill: the whole workspace (null), or the Boxes and coworkers named.
export const PUT = apiRoute(mobileApi.setBrainSkillAudience, { auth: 'member' }, async ({ params, body }) => {
    const set = await setBrainSkillAudienceAction(params.slug, body.audience)
    if (!set.ok) throw new ApiError(400, set)
    return { skill: set.skill }
})
