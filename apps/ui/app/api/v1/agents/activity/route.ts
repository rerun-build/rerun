import { actorFromContext } from '@/app/api/_auth/access'
import { readTeamActivities } from '@/app/api/_services/thread-activity.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.listTeamActivities, { auth: 'member' }, async ({ ctx }) => readTeamActivities(actorFromContext(ctx)))
