import { setBrainSkillJoinLockAction } from '@/app/api/_actions/brain.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// Whether a coworker outside the audience may join the skill on its own.
export const PUT = apiRoute(mobileApi.setBrainSkillJoinLock, { auth: 'member' }, async ({ params, body }) => {
    const set = await setBrainSkillJoinLockAction(params.slug, body.locked)
    if (!set.ok) throw new ApiError(400, set)
    return { skill: set.skill }
})
