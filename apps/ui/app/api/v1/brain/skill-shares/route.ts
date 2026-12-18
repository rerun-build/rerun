import { shareSkillToBrainAction } from '@/app/api/_actions/brain.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const POST = apiRoute(mobileApi.shareSkillToBrain, { auth: 'member' }, async ({ body }) => {
    const shared = await shareSkillToBrainAction(body.agentId, body.slug, body.audience ?? null)
    if (!shared.ok) throw new ApiError(400, shared)
    return { skill: shared.skill }
})
