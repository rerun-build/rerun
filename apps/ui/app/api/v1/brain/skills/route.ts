import { createBrainSkillAction, listBrainSkillsAction } from '@/app/api/_actions/brain.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// No machine reads as a Brain without skills yet.
export const GET = apiRoute(mobileApi.listBrainSkills, { auth: 'member' }, async () => (await listBrainSkillsAction()) ?? { available: false, audienceAvailable: false, historyAvailable: false, skills: [], boxes: [], coworkers: [] })

export const POST = apiRoute(mobileApi.createBrainSkill, { auth: 'member' }, async ({ body }) => {
    const created = await createBrainSkillAction(body)
    if (!created.ok) throw new ApiError(400, created)
    return { skill: created.skill }
})
