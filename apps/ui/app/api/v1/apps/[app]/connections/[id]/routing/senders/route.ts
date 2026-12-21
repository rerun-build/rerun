import { whatsappRoutingView } from '@/app/api/_services/paid-app-view.service'
import { addSenderRoute } from '@/app/api/_services/sender-routes.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { isWhatsapp, paidAppOf, rowId, withPaidAppRefusal } from '@/app/api/v1/_lib/paid-app'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const POST = apiRoute(mobileApi.addWhatsappSender, { auth: { permission: 'apps.paid' } }, async ({ params, body }) =>
    withPaidAppRefusal(async () => {
        await paidAppOf(params, isWhatsapp)
        return whatsappRoutingView(await addSenderRoute(rowId(params.id), { ...body, name: body.name || null }))
    })
)
