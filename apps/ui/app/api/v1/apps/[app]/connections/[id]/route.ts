import { disconnectPaidAppAccount } from '@/app/api/_services/paid-app-disconnect.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { paidAppOf, rowId, withPaidAppRefusal } from '@/app/api/v1/_lib/paid-app'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const DELETE = apiRoute(mobileApi.disconnectPaidAppAccount, { auth: { permission: 'apps.paid' } }, async ({ params }) =>
    withPaidAppRefusal(async () => {
        await disconnectPaidAppAccount(await paidAppOf(params), rowId(params.id))
    })
)
