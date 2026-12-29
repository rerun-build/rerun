import 'server-only'

import { DAY_MS, PARTNER_OFFERS, isPartnerOfferSlug, type PartnerOfferSlug } from '@rerun/contracts'
import { isLocale } from '@rerun/i18n'
import { after } from 'next/server'
import type Stripe from 'stripe'
import type { Database } from '@/app/api/database.types'
import { sendPartnerOfferEmail } from '@/app/api/_services/email.service'
import { refuseManagedWorkspace } from '@/app/api/_auth/managed-workspace'
import { UnauthenticatedError } from '@/app/api/_auth/ownership'
import { requirePermission } from '@/app/api/_auth/permissions'
import { getAppOrigin } from '@/lib/app-origin'
import { AppError } from '@/lib/i18n/action-error'
import { requestLocale } from '@/lib/i18n/request-locale'
import { affiliateReferralMetadata } from '@/ee/lib/billing/affiliate'
import { addMonthsOnDay } from '@/ee/lib/billing/cancel-flow'
import { findCheckoutSession } from '@/ee/lib/billing/checkout-session'
import { PARTNER_OFFER_CONSENT } from '@/ee/lib/billing/consent'
import { BASE_PLAN_SLUG, PLAN_CURRENCY, isLifetimePlan } from '@/ee/lib/billing/plans'
import { basePriceId, idOf, stripe } from '@/ee/lib/billing/stripe'
import { selectSingle } from '@/supabase/supabase-helpers'
import { reportPlanPaymentAdConversions } from './billing-ad-conversions.service'
import { refuseSecondPlanSubscription } from './billing/checkout'
import { PARTNER_OFFER_COUPON_PREFIX, PARTNER_OFFER_KIND } from './billing/subscription'
import { adoptCheckoutPaymentMethodAsDefault, applySubscriptionToWorkspace, stampFirstPlanPayment } from './billing/webhooks'
import { rewardReferral } from './referral.service'

type WorkspaceUpdate = Database['public']['Tables']['workspaces']['Update']

// The base plan sold on a partner's unlisted page of the landing: paid before any account exists,
// then claimed by the workspace the buyer signs in to. The first months cost one small charge, the
// plan then renews at its usual price.
//
// Stripe has no coupon for "these months for this amount": the base plan's monthly price is taken off
// for those months, and the offer's price is a one-time line on the first invoice. An amount and never
// a percentage: the yearly price sits on the same product, and a switch to it during the offer must
// still pay its year, less one month.
//
// Fixed id, so the coupon is created by the first sale and found again by every later one; a new base
// price makes a new one.
async function ensureOfferCoupon(partner: PartnerOfferSlug, price: Stripe.Price): Promise<string> {
    const { months, name } = PARTNER_OFFERS[partner]
    const product = idOf(price.product)
    if (!product || !price.unit_amount) throw new Error('The base price has no product or no amount')

    const id = `${PARTNER_OFFER_COUPON_PREFIX}${partner}_${months}_months_${price.unit_amount}`
    try {
        return (await stripe.coupons.retrieve(id)).id
    } catch (err) {
        if ((err as { code?: string }).code !== 'resource_missing') throw err
    }

    const coupon = await stripe.coupons.create({ id, name: `${name}: first ${months} months`, amount_off: price.unit_amount, currency: PLAN_CURRENCY, duration: 'repeating', duration_in_months: months, applies_to: { products: [product] } })
    return coupon.id
}

// When the first full-price renewal of an offer bills: its anchor moved on by the offer's months, the
// day held to the month's last as Stripe does (an anchor on the 31st renews on April 30th).
export function offerRenewsAt(anchorSeconds: number, months: number): Date {
    return addMonthsOnDay(new Date(anchorSeconds * 1000), months)
}

function offerTaxCode(basePrice: Stripe.Price): { tax_code: string } | Record<string, never> {
    const product = typeof basePrice.product === 'string' ? null : basePrice.product
    const taxCode = product && !product.deleted ? idOf(product.tax_code) : null
    return taxCode ? { tax_code: taxCode } : {}
}

export async function createPartnerOfferCheckoutUrl(partner: PartnerOfferSlug, cancelUrl: string): Promise<string> {
    const { name, months, priceCents } = PARTNER_OFFERS[partner]
    const origin = await getAppOrigin()
    const referral = await affiliateReferralMetadata()
    const metadata: Stripe.MetadataParam = { kind: PARTNER_OFFER_KIND, partner, locale: await requestLocale(), ...referral }
    const basePrice = await stripe.prices.retrieve(basePriceId('monthly'), { expand: ['product'] })

    const checkout = await stripe.checkout.sessions.create({
        mode: 'subscription',
        // Spelled out like the plan checkout: left to Stripe, the buyer's IP picks the currency.
        currency: PLAN_CURRENCY,
        line_items: [
            { price: basePriceId('monthly'), quantity: 1 },
            // Taxed as the plan it pays for: without a code, Stripe applies the account's default one, which
            // charged Luxembourg's VAT to buyers outside the EU on a line the plan itself is not taxed on (RER-1482).
            { price_data: { currency: PLAN_CURRENCY, unit_amount: priceCents, tax_behavior: 'exclusive', product_data: { name: `${name} offer: your first ${months} months`, ...offerTaxCode(basePrice) } }, quantity: 1 },
        ],
        discounts: [{ coupon: await ensureOfferCoupon(partner, basePrice) }],
        // No trial: the offer is the first months, and a `trialing` subscription is capped like one.
        subscription_data: { metadata: { plan: BASE_PLAN_SLUG, ...metadata } },
        // Card only, like the lifetime page: a delayed method completes the session `unpaid`, and only
        // a paid session can be claimed.
        payment_method_types: ['card'],
        automatic_tax: { enabled: true },
        tax_id_collection: { enabled: true },
        ...PARTNER_OFFER_CONSENT,
        metadata,
        // {CHECKOUT_SESSION_ID} is a Stripe literal, not a template hole to interpolate.
        success_url: claimUrl(origin, '{CHECKOUT_SESSION_ID}'),
        cancel_url: cancelUrl,
    })
    if (!checkout.url) throw new Error('Stripe did not return a checkout URL')
    return checkout.url
}

function claimUrl(origin: string, sessionId: string): string {
    return `${origin}/offer/claim?session_id=${sessionId}`
}

export function isPartnerOfferCheckoutSession(session: Stripe.Checkout.Session): boolean {
    return session.metadata?.kind === PARTNER_OFFER_KIND
}

export async function paidPartnerOfferSession(sessionId: string): Promise<Stripe.Checkout.Session | null> {
    const session = await findCheckoutSession(sessionId)
    return session && isPartnerOfferCheckoutSession(session) && session.status === 'complete' && session.payment_status === 'paid' ? session : null
}

// Puts the subscription a buyer paid for on the workspace they are signed in to. Claimed once: the
// subscription then carries its workspace, and any other workspace is refused. The same workspace
// runs every step again, each of them safe to repeat, so a claim cut short finishes on the next visit.
export async function claimPartnerOffer(sessionId: string): Promise<void> {
    const { workspace: sessionWorkspace, authUser, supabase } = await requirePermission('workspace.billing', 'adminOnlyBilling')
    // A visitor the proxy signed in anonymously has a workspace of its own, which nobody would find again.
    if (authUser.is_anonymous) throw new UnauthenticatedError()
    const workspaceId = sessionWorkspace.id

    const checkout = await paidPartnerOfferSession(sessionId)
    const subscriptionId = idOf(checkout?.subscription)
    const customerId = idOf(checkout?.customer)
    if (!checkout || !subscriptionId || !customerId) throw new AppError('offerNotFound')

    const subscription = await stripe.subscriptions.retrieve(subscriptionId)
    const claimedBy = subscription.metadata?.workspace_id
    if (claimedBy && claimedBy !== String(workspaceId)) throw new AppError('offerAlreadyClaimed')
    // Never claimed before the end of its months: deliverPartnerOfferCheckout ended it.
    if (subscription.status === 'canceled' || subscription.status === 'incomplete_expired') throw new AppError('offerUnavailable')

    const { data: workspace } = await selectSingle(supabase, 'workspaces', ['plan', 'stripe_customer_id', 'stripe_subscription_id', 'organization_id'] as const, { id: workspaceId })
    refuseManagedWorkspace(workspace)
    if (isLifetimePlan(workspace)) throw new AppError('lifetimePlan')
    const trial = await trialToReplace(workspace?.stripe_subscription_id, subscription.id)
    await refuseSecondPlanSubscription(workspaceId, workspace?.stripe_customer_id ?? customerId, { besides: trial ? [subscription.id, trial.id] : [subscription.id] })

    const claimed = await claimSubscription(subscription.id, workspaceId)
    await stripe.customers.update(customerId, { metadata: { workspace_id: String(workspaceId) } })

    // The buyer's customer becomes the workspace's: the portal, the invoices and the renewals are on
    // it. A customer the workspace had before has nothing live left on it but a trial, ended below.
    const { error } = await supabase.from('workspaces').update<WorkspaceUpdate>({ stripe_customer_id: customerId }).eq('id', workspaceId)
    if (error) throw new Error(`Could not attach the offer's customer: ${error.message}`)

    // Without waiting for the webhook of the update above, which repeats the same idempotent sync.
    await applySubscriptionToWorkspace(claimed)

    // After the sync, never before: ended while still the workspace's plan, the trial's deletion
    // would switch its coworkers off. Now its webhook finds another plan on the workspace and leaves it.
    if (trial) await stripe.subscriptions.cancel(trial.id)

    await settleOfferPayment(checkout, { firstClaim: !claimedBy })
}

// The trial a workspace is on when it claims an offer: the offer replaces it, and any other live plan
// is still refused.
async function trialToReplace(currentId: string | null | undefined, offerId: string): Promise<Stripe.Subscription | null> {
    if (!currentId || currentId === offerId) return null
    const current = await stripe.subscriptions.retrieve(currentId)
    return current.status === 'trialing' ? current : null
}

// One key per subscription: a second workspace racing for it sends other parameters under the same
// key, which Stripe refuses. The end set for an unclaimed offer goes in the same update as the workspace.
async function claimSubscription(subscriptionId: string, workspaceId: number): Promise<Stripe.Subscription> {
    try {
        return await stripe.subscriptions.update(subscriptionId, { metadata: { workspace_id: String(workspaceId) }, cancel_at: '' }, { idempotencyKey: `partner-offer-claim:${subscriptionId}` })
    } catch (err) {
        if ((err as { type?: string }).type === 'StripeIdempotencyError') throw new AppError('offerAlreadyClaimed')
        throw err
    }
}

// The offer's charge was paid before any workspace held the subscription, so its `invoice.paid` could
// neither stamp the first payment, reward a referral nor tell the ads. All three run here once a
// workspace does. The first two stand down on a second run; the ads remember nothing past 48 hours,
// so only the claim that puts the workspace on the subscription tells them, and a claim cut short
// after that point loses its event, best effort like every report to the ads.
async function settleOfferPayment(checkout: Stripe.Checkout.Session, { firstClaim }: { firstClaim: boolean }): Promise<void> {
    const invoiceId = idOf(checkout.invoice)
    if (!invoiceId) return
    const invoice = await stripe.invoices.retrieve(invoiceId)
    await stampFirstPlanPayment(invoice)
    await rewardReferral(invoice)
    if (firstClaim) after(() => reportPlanPaymentAdConversions(invoice))
}

// A day before the first full-price renewal, unless a workspace claims it first: a buyer who never
// signs in is not charged the plan for a workspace they never had. Stripe applies the updates of a
// subscription one after the other, and the claim clears this in the same update that writes its
// workspace, so an answer that already carries one means the claim went first.
async function endUnclaimedOffer(subscription: Stripe.Subscription, months: number): Promise<void> {
    if (subscription.metadata?.workspace_id) return
    const cancelAt = Math.floor((offerRenewsAt(subscription.billing_cycle_anchor, months).getTime() - DAY_MS) / 1000)
    const updated = await stripe.subscriptions.update(subscription.id, { cancel_at: cancelAt, proration_behavior: 'none' })
    if (updated.metadata?.workspace_id) await stripe.subscriptions.update(subscription.id, { cancel_at: '' })
}

// `checkout.session.completed`: the claim link reaches the buyer even when the tab was closed before
// they signed in. A failed email throws, so Stripe delivers the event again and the email with it.
export async function deliverPartnerOfferCheckout(session: Stripe.Checkout.Session): Promise<void> {
    if (session.payment_status !== 'paid') return
    const partner = session.metadata?.partner ?? ''
    if (!isPartnerOfferSlug(partner)) return
    const { name, months } = PARTNER_OFFERS[partner]

    const subscriptionId = idOf(session.subscription)
    if (subscriptionId) {
        const subscription = await stripe.subscriptions.retrieve(subscriptionId)
        // The card the offer was paid with is the one the plan renews on once the offer months are over.
        await adoptCheckoutPaymentMethodAsDefault(session, subscription)
        await endUnclaimedOffer(subscription, months)
    }

    const email = session.customer_details?.email
    if (!email) return

    const locale = session.metadata?.locale
    const sent = await sendPartnerOfferEmail({ to: email, partner: name, months, claimUrl: claimUrl(await getAppOrigin(), session.id), locale: isLocale(locale) ? locale : undefined })
    if (!sent.ok) throw new Error(`Could not email the partner offer link of ${session.id}: ${sent.error}`)
}
