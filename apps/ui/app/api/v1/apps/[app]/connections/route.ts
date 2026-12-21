import { connectLinkedin, connectWhatsapp } from '@/app/api/_services/apps.service'
import { connectOutcomeView } from '@/app/api/_services/paid-app-view.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { paidAppOf, withPaidAppRefusal } from '@/app/api/v1/_lib/paid-app'
import { isLinkupSlug } from '@/lib/apps/registry'
import { linkedinConnectRequestSchema, mobileApi, whatsappConnectRequestSchema } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// A new account, or `connectionId` signed in again: LinkedIn with its credentials, WhatsApp with the
// number to link. The sign-in may stop on a step (a code, an approval) the next calls finish.
export const POST = apiRoute(mobileApi.connectPaidAppAccount, { auth: { permission: 'apps.paid' } }, async ({ params, body }) =>
    withPaidAppRefusal(async () => {
        const slug = await paidAppOf(params, isLinkupSlug)
        const outcome = slug === 'linkedin' ? await connectLinkedin(linkedinConnectRequestSchema.parse(body)) : await connectWhatsapp(whatsappConnectRequestSchema.parse(body))
        return connectOutcomeView(outcome)
    })
)
