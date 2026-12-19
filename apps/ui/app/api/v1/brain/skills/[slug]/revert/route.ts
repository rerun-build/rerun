import { revertBrainSkillAction } from '@/app/api/_actions/brain.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The skill goes back to a version, unless it changed since the one the person was looking at.
export const POST = apiRoute(mobileApi.revertBrainSkill, { auth: 'member' }, async ({ params, body }) => {
    const reverted = await revertBrainSkillAction(params.slug, body.revisionId, body.expectedHash)
    if (!reverted.ok) throw new ApiError(reverted.code === 'brainSkillChangedSince' ? 409 : 400, reverted)
    return { skill: reverted.skill }
})
