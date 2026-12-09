import { isPartnerOfferSlug } from '@rerun/contracts'
import { BILLING_ENABLED } from '@rerun/cloud/billing'
import { createPartnerOfferCheckoutUrl } from '@/ee/services/partner-offer.service'
import { landingReturnUrl } from '@/lib/site'

// The button of a partner's offer page on the landing (`/offer/<partner>`): paid with no account,
// claimed on a workspace afterwards (/offer/claim). Under api/public/ like the lifetime checkout, so a
// click mints no anonymous user on its way to Stripe.
export async function GET(request: Request, { params }: { params: Promise<{ partner: string }> }): Promise<Response> {
    const { partner } = await params
    if (!BILLING_ENABLED || !isPartnerOfferSlug(partner)) return new Response(null, { status: 404 })
    const cancelUrl = landingReturnUrl(new URL(request.url).searchParams.get('from'), `/offer/${partner}`)
    return Response.redirect(await createPartnerOfferCheckoutUrl(partner, cancelUrl), 303)
}
