import { readPlanNudge, recordPlanNudgeShown } from '@/app/api/_services/plan-nudge.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.getPlanNudge, { auth: 'member' }, async ({ ctx }) => readPlanNudge(ctx))
export const POST = apiRoute(mobileApi.recordPlanNudgeShown, { auth: { permission: 'workspace.billing' } }, async ({ ctx }) => recordPlanNudgeShown(ctx))
