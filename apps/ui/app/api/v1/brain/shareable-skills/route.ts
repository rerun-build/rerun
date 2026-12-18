import { listShareableSkillsAction } from '@/app/api/_actions/brain.actions'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The coworkers' own skills that could move into the Brain.
export const GET = apiRoute(mobileApi.listShareableSkills, { auth: 'member' }, async () => listShareableSkillsAction())
