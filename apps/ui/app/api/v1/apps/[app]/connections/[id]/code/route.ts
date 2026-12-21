import { resendAppCode } from '@/app/api/_services/apps.service'
import { newCodeView } from '@/app/api/_services/paid-app-view.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { paidAppOf, rowId, withPaidAppRefusal } from '@/app/api/v1/_lib/paid-app'
import { isLinkupSlug } from '@/lib/apps/registry'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// A new code sent by LinkedIn, or a new pairing code for WhatsApp, which comes back in the answer.
export const POST = apiRoute(mobileApi.resendPaidAppCode, { auth: { permission: 'apps.paid' } }, async ({ params }) =>
    withPaidAppRefusal(async () => newCodeView(await resendAppCode(await paidAppOf(params, isLinkupSlug), rowId(params.id))))
)
