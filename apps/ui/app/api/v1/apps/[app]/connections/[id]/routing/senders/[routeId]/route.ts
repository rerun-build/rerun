import { whatsappRoutingView } from '@/app/api/_services/paid-app-view.service'
import { removeSenderRoute, setSenderRouteAgent } from '@/app/api/_services/sender-routes.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { isWhatsapp, paidAppOf, rowId } from '@/app/api/v1/_lib/paid-app'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// A sender's route is read back through its own number: the service checks it belongs to the workspace.
export const PATCH = apiRoute(mobileApi.setWhatsappSenderAgent, { auth: { permission: 'apps.paid' } }, async ({ params, body }) => {
    await paidAppOf(params, isWhatsapp)
    return whatsappRoutingView(await setSenderRouteAgent(rowId(params.routeId), body.agentId))
})

export const DELETE = apiRoute(mobileApi.removeWhatsappSender, { auth: { permission: 'apps.paid' } }, async ({ params }) => {
    await paidAppOf(params, isWhatsapp)
    return whatsappRoutingView(await removeSenderRoute(rowId(params.routeId)))
})
