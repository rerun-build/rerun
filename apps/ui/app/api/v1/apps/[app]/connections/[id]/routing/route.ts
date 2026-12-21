import { whatsappRoutingView } from '@/app/api/_services/paid-app-view.service'
import { getSenderRouting, setUnlistedRoute } from '@/app/api/_services/sender-routes.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { isWhatsapp, paidAppOf, rowId } from '@/app/api/v1/_lib/paid-app'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// Who answers on a WhatsApp number, sender by sender: a setting of the number, so an admin's.
export const GET = apiRoute(mobileApi.getWhatsappRouting, { auth: { permission: 'apps.paid' } }, async ({ params }) => {
    await paidAppOf(params, isWhatsapp)
    return whatsappRoutingView(await getSenderRouting(rowId(params.id)))
})

// Who gets the senders the number does not list: every coworker that holds it, nobody, or one of them.
export const PUT = apiRoute(mobileApi.setWhatsappUnlisted, { auth: { permission: 'apps.paid' } }, async ({ params, body }) => {
    await paidAppOf(params, isWhatsapp)
    return whatsappRoutingView(await setUnlistedRoute(rowId(params.id), body))
})
