import { listGeneralThreadsOfPlace } from '@/app/api/_services/thread-folders.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { historyCursorSchema } from '@/lib/chat/history-filter'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.listGeneralThreads, { auth: 'member' }, async ({ params, ctx, query }) =>
    listGeneralThreadsOfPlace(ctx, params.id, historyCursorSchema.parse(query.before), query.origin, query.routine ? { name: query.routine, byTitle: query.routineByTitle === 'true' } : undefined, query.folder),
)
