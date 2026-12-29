import { listThreadPlaces } from '@/app/api/_services/thread-folders.service'
import { actorFromContext } from '@/app/api/_auth/access'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// A build before folders asks for no `filed`, and counts every thread in its place.
export const GET = apiRoute(mobileApi.listThreadPlaces, { auth: 'member' }, async ({ params, ctx, query }) => listThreadPlaces(params.id, actorFromContext(ctx), query.filed === 'out'))
