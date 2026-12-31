import { BILLING_ENABLED } from '@rerun/cloud/billing'
import { createLifetimeCheckoutUrl } from '@/ee/services/lifetime-deal.service'
import { requestCurrency } from '@/ee/lib/billing/currency'
import { landingReturnUrl } from '@/lib/site'
import { isCurrency } from '@rerun/contracts'

// The "Get lifetime access" button of the lifetime deal page: no account needed to pay, the code is
// redeemed on a workspace afterwards. A link and not a form, so the landing stays a static page.
// The page sits at an unlisted path of the landing, named only there: it passes it as `from`, so a
// buyer who leaves Checkout comes back to it.
// Under api/public/, which the proxy leaves alone: a click must not mint an anonymous user and a
// workspace for someone who is only on their way to Stripe.
export async function GET(request: Request): Promise<Response> {
    if (!BILLING_ENABLED) return new Response(null, { status: 404 })
    const { searchParams } = new URL(request.url)
    const shown = searchParams.get('currency')
    const currency = isCurrency(shown) ? shown : await requestCurrency()
    return Response.redirect(await createLifetimeCheckoutUrl(landingReturnUrl(searchParams.get('from')), currency), 303)
}
