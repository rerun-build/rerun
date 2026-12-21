import { getPaidAppView } from '@/app/api/_services/paid-app-view.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { paidAppOf, withPaidAppRefusal } from '@/app/api/v1/_lib/paid-app'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// Open to every member: one whose role does not connect accounts still lends them to a coworker.
export const GET = apiRoute(mobileApi.getPaidApp, { auth: 'member' }, async ({ ctx, params }) => withPaidAppRefusal(async () => getPaidAppView(ctx, await paidAppOf(params))))
