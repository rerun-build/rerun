import { deleteBrainSkillAction, updateBrainSkillAction } from '@/app/api/_actions/brain.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const PATCH = apiRoute(mobileApi.updateBrainSkill, { auth: 'member' }, async ({ params, body }) => {
    const updated = await updateBrainSkillAction(params.slug, body)
    if (!updated.ok) throw new ApiError(400, updated)
    return { skill: updated.skill }
})

export const DELETE = apiRoute(mobileApi.deleteBrainSkill, { auth: 'member' }, async ({ params }) => {
    const deleted = await deleteBrainSkillAction(params.slug)
    if (!deleted.ok) throw new ApiError(400, deleted.error ?? 'Could not delete the skill')
})
