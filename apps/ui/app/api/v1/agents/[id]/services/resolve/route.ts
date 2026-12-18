import { actorFromContext, assertAgentAccess } from '@/app/api/_auth/access'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { callerLocale } from '@/app/api/v1/_lib/caller-locale'
import { resolveServices } from '@/app/api/v1/_lib/service-view'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The app-setup block's cards in one call: details and catalog metadata for every suggested slug. A
// coworker out of the member's reach is refused whole, rather than each of its apps read as unknown.
export const POST = apiRoute(mobileApi.resolveServices, { auth: 'member' }, async ({ req, ctx, params, body }) => {
    const actor = actorFromContext(ctx)
    await assertAgentAccess(params.id, 'use', actor)
    return resolveServices(params.id, body.services, actor, callerLocale(req, ctx))
})
