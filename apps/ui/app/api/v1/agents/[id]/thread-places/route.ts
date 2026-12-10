import { listAgentThreadPlaces } from '@/app/api/_services/thread-places.service'
import { actorFromContext } from '@/app/api/_auth/access'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.listThreadPlaces, { auth: 'member' }, async ({ params, ctx }) => listAgentThreadPlaces(params.id, actorFromContext(ctx)))
