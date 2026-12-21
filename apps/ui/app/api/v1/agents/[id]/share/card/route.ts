import { prepareCoworkerShareCard } from '@/app/api/_services/coworker-share.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { callerLocale } from '@/app/api/v1/_lib/caller-locale'
import { coworkerCardResponse } from '@/lib/coworker-share/card'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// One card of the coworker as a picture, for the share sheet's carousel and the places it sends it.
// Nothing of it is made public.
export const GET = apiRoute(mobileApi.getCoworkerShareCard, { auth: 'member' }, async ({ req, ctx, params, query }) => {
    await prepareCoworkerShareCard(ctx, params.id)
    return coworkerCardResponse(req, { workspaceId: ctx.workspace.id, agentId: params.id, userId: ctx.userId, card: query.card, format: query.format, locale: callerLocale(req, ctx) })
})
