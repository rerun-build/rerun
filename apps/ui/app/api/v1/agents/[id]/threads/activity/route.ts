import { actorFromContext } from '@/app/api/_auth/access'
import { readThreadActivities } from '@/app/api/_services/thread-activity.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.listThreadActivities, { auth: 'member' }, async ({ params, ctx }) => readThreadActivities(params.id, actorFromContext(ctx)))
