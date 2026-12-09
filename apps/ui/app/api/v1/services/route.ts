import { actorFromContext } from '@/app/api/_auth/access'
import { browseServices, searchServices } from '@/app/api/_services/services.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { toSearchResultView } from '@/app/api/v1/_lib/service-view'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.searchServices, { auth: 'member' }, async ({ ctx, query }) => {
    const actor = actorFromContext(ctx)
    const { results } = query.query?.trim() ? await searchServices(query.agentId, query.query, query.category, actor) : await browseServices(query.agentId, { category: query.category, offset: query.offset, limit: query.limit }, actor)
    return results.map(toSearchResultView)
})
