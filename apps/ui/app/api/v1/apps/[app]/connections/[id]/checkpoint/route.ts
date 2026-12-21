import { cancelAppConnect, submitAppCheckpoint } from '@/app/api/_services/apps.service'
import { connectOutcomeView } from '@/app/api/_services/paid-app-view.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { paidAppOf, rowId, withPaidAppRefusal } from '@/app/api/v1/_lib/paid-app'
import { isLinkupSlug } from '@/lib/apps/registry'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The code LinkedIn sent, or without one, whether the approval or the WhatsApp link went through: the
// app asks every few seconds while the person does it on their phone.
export const POST = apiRoute(mobileApi.checkPaidAppSignIn, { auth: { permission: 'apps.paid' } }, async ({ params, body }) =>
    withPaidAppRefusal(async () => connectOutcomeView(await submitAppCheckpoint(await paidAppOf(params, isLinkupSlug), rowId(params.id), body.code)))
)

// A sign-in left half-way: the account opened for it goes, a reconnect falls back to signed out.
export const DELETE = apiRoute(mobileApi.cancelPaidAppSignIn, { auth: { permission: 'apps.paid' } }, async ({ params }) => {
    await cancelAppConnect(await paidAppOf(params, isLinkupSlug), rowId(params.id))
})
