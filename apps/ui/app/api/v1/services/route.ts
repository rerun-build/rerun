import { actorFromContext } from '@/app/api/_auth/access'
import { getCatalogCopy } from '@/app/api/_services/catalog-copy.service'
import { browseServices, searchServices } from '@/app/api/_services/services.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { toSearchResultView, withCatalogCopy } from '@/app/api/v1/_lib/service-view'
import { callerLocale } from '@/app/api/v1/_lib/caller-locale'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.searchServices, { auth: 'member' }, async ({ req, ctx, query }) => {
    const actor = actorFromContext(ctx)
    const { results } = query.query?.trim() ? await searchServices(query.agentId, query.query, query.category, actor) : await browseServices(query.agentId, { category: query.category, offset: query.offset, limit: query.limit }, actor)
    const copy = await getCatalogCopy(results.map(result => result.slug))
    const locale = callerLocale(req, ctx)
    return results.map(result => withCatalogCopy(toSearchResultView(result), copy.get(result.slug), locale))
})
