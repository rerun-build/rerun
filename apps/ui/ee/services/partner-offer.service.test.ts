import { beforeEach, describe, expect, it, vi } from 'vitest'

import { requirePermission } from '@/app/api/_auth/permissions'
import { sendPartnerOfferEmail } from '@/app/api/_services/email.service'
import { stripe } from '@/ee/lib/billing/stripe'
import { fakeSupabase, writeMethodOf, type FakeSupabase } from '@/test/supabase-fake'
import { reportPlanPaymentAdConversions } from './billing-ad-conversions.service'
import { refuseSecondPlanSubscription } from './billing/checkout'
import { adoptCheckoutPaymentMethodAsDefault, applySubscriptionToWorkspace, stampFirstPlanPayment } from './billing/webhooks'
import { claimPartnerOffer, createPartnerOfferCheckoutUrl, deliverPartnerOfferCheckout, offerRenewsAt } from './partner-offer.service'
import { rewardReferral } from './referral.service'

vi.mock('@/ee/lib/billing/stripe', async importOriginal => ({ ...(await importOriginal<typeof import('@/ee/lib/billing/stripe')>()), stripe: (await import('@/ee/test/stripe-fake')).fakeStripe() }))
vi.mock('@/app/api/_auth/permissions', () => ({ requirePermission: vi.fn() }))
vi.mock('./billing/checkout', () => ({ refuseSecondPlanSubscription: vi.fn() }))
vi.mock('./billing/webhooks', () => ({ applySubscriptionToWorkspace: vi.fn(), adoptCheckoutPaymentMethodAsDefault: vi.fn(), stampFirstPlanPayment: vi.fn() }))
vi.mock('./referral.service', () => ({ rewardReferral: vi.fn() }))
vi.mock('./billing-ad-conversions.service', () => ({ reportPlanPaymentAdConversions: vi.fn() }))
vi.mock('next/server', () => ({ after: (task: () => unknown) => task() }))
vi.mock('@/app/api/_services/email.service', () => ({ sendPartnerOfferEmail: vi.fn() }))
vi.mock('@/lib/i18n/request-locale', () => ({ requestLocale: vi.fn().mockResolvedValue('fr') }))
vi.mock('@/lib/app-origin', () => ({ getAppOrigin: vi.fn().mockResolvedValue('https://app.rerun.test') }))
vi.mock('@/ee/lib/billing/affiliate', () => ({ affiliateReferralMetadata: vi.fn().mockResolvedValue({ affonso_referral: 'ref_1' }) }))

const COUPON = 'rerun_partner_joinsecret_3_months_2900'
const SESSION = { id: 'cs_test_1', metadata: { kind: 'partner_offer', partner: 'joinsecret' }, status: 'complete', payment_status: 'paid', subscription: 'sub_offer', customer: 'cus_offer', invoice: 'in_offer' }
const ANCHOR = Date.UTC(2026, 0, 31, 10) / 1000
const SUBSCRIPTION = { id: 'sub_offer', customer: 'cus_offer', status: 'active', billing_cycle_anchor: ANCHOR, metadata: { kind: 'partner_offer', partner: 'joinsecret' } }

let db: FakeSupabase
let workspaceRow: Record<string, unknown>

function signedIn({ anonymous = false } = {}) {
    vi.mocked(requirePermission).mockResolvedValue({ workspace: { id: 7 }, authUser: { id: 'user-1', is_anonymous: anonymous }, supabase: db.client } as never)
}

beforeEach(() => {
    vi.clearAllMocks()
    workspaceRow = { plan: 'free', stripe_customer_id: null, stripe_subscription_id: null, organization_id: null }
    db = fakeSupabase((table, calls) => (table === 'workspaces' && !writeMethodOf(calls) ? { data: workspaceRow } : undefined))
    signedIn()
    vi.mocked(stripe.checkout.sessions.retrieve).mockResolvedValue(SESSION as never)
    vi.mocked(stripe.subscriptions.retrieve).mockImplementation(async id => (id === 'sub_trial' ? { id: 'sub_trial', status: 'trialing' } : SUBSCRIPTION) as never)
    vi.mocked(stripe.subscriptions.update).mockImplementation(async (_id, params) => ({ ...SUBSCRIPTION, metadata: { ...SUBSCRIPTION.metadata, ...(params as { metadata?: object }).metadata } }) as never)
    vi.mocked(stripe.invoices.retrieve).mockResolvedValue({ id: 'in_offer', amount_paid: 900 } as never)
    vi.mocked(stripe.prices.retrieve).mockResolvedValue({ id: 'price_base', product: { id: 'prod_rerun', tax_code: 'txcd_10103001' }, unit_amount: 2900 } as never)
    vi.mocked(stripe.checkout.sessions.create).mockResolvedValue({ url: 'https://checkout.stripe.test/cs_1' } as never)
    vi.mocked(stripe.coupons.retrieve).mockResolvedValue({ id: COUPON } as never)
    vi.mocked(sendPartnerOfferEmail).mockResolvedValue({ ok: true, id: 'em_1' })
})

describe('createPartnerOfferCheckoutUrl', () => {
    it('sells the base plan with its first months taken off and the offer price charged once, without a trial or a promotion code', async () => {
        await expect(createPartnerOfferCheckoutUrl('joinsecret', 'https://rerun.test/offer/joinsecret')).resolves.toBe('https://checkout.stripe.test/cs_1')

        const params = vi.mocked(stripe.checkout.sessions.create).mock.calls[0][0]!
        expect(params).toMatchObject({
            mode: 'subscription',
            currency: 'usd',
            line_items: [
                { price: 'price_base', quantity: 1 },
                { price_data: { currency: 'usd', unit_amount: 900, tax_behavior: 'exclusive', product_data: { tax_code: 'txcd_10103001' } }, quantity: 1 },
            ],
            discounts: [{ coupon: COUPON }],
            payment_method_types: ['card'],
            metadata: { kind: 'partner_offer', partner: 'joinsecret', locale: 'fr', affonso_referral: 'ref_1' },
            subscription_data: { metadata: { plan: 'base', kind: 'partner_offer', partner: 'joinsecret' } },
            success_url: 'https://app.rerun.test/offer/claim?session_id={CHECKOUT_SESSION_ID}',
            cancel_url: 'https://rerun.test/offer/joinsecret',
        })
        expect(params.subscription_data).not.toHaveProperty('trial_period_days')
        expect(params).not.toHaveProperty('allow_promotion_codes')
        expect(stripe.coupons.create).not.toHaveBeenCalled()
    })

    // RER-1482: without a code the line took the account's default one, and Luxembourg's VAT with it.
    it("taxes the offer's one-time line under the plan's own tax code, read off the base product", async () => {
        await createPartnerOfferCheckoutUrl('joinsecret', 'https://rerun.test/offer/joinsecret')

        expect(stripe.prices.retrieve).toHaveBeenCalledTimes(1)
        expect(stripe.prices.retrieve).toHaveBeenCalledWith('price_base', { expand: ['product'] })
        const offerLine = vi.mocked(stripe.checkout.sessions.create).mock.calls[0][0]!.line_items![1]
        expect(offerLine.price_data?.product_data).toEqual({ name: 'JoinSecret offer: your first 3 months', tax_code: 'txcd_10103001' })
    })

    it('creates the coupon on the first sale: one monthly base price off each offer month, so a yearly switch still pays its year', async () => {
        vi.mocked(stripe.coupons.retrieve).mockRejectedValue(Object.assign(new Error('No such coupon'), { code: 'resource_missing' }))
        vi.mocked(stripe.coupons.create).mockResolvedValue({ id: COUPON } as never)

        await createPartnerOfferCheckoutUrl('joinsecret', 'https://rerun.test/offer/joinsecret')

        const coupon = vi.mocked(stripe.coupons.create).mock.calls[0][0]!
        expect(coupon).toMatchObject({ id: COUPON, amount_off: 2900, currency: 'usd', duration: 'repeating', duration_in_months: 3, applies_to: { products: ['prod_rerun'] } })
        expect(coupon).not.toHaveProperty('percent_off')
    })
})

describe('claimPartnerOffer', () => {
    it('puts the paid subscription and its customer on the workspace, then applies the plan', async () => {
        await claimPartnerOffer('cs_test_1')

        expect(refuseSecondPlanSubscription).toHaveBeenCalledWith(7, 'cus_offer', { besides: ['sub_offer'] })
        expect(stripe.subscriptions.update).toHaveBeenCalledWith('sub_offer', { metadata: { workspace_id: '7' }, cancel_at: '' }, { idempotencyKey: 'partner-offer-claim:sub_offer' })
        expect(stripe.customers.update).toHaveBeenCalledWith('cus_offer', { metadata: { workspace_id: '7' } })
        expect(db.writes('workspaces')).toEqual([expect.objectContaining({ method: 'update', payload: { stripe_customer_id: 'cus_offer' } })])
        expect(applySubscriptionToWorkspace).toHaveBeenCalledWith(expect.objectContaining({ id: 'sub_offer', metadata: expect.objectContaining({ workspace_id: '7' }) }))
    })

    it('checks the customer the workspace already had for a live plan', async () => {
        workspaceRow.stripe_customer_id = 'cus_old'
        await claimPartnerOffer('cs_test_1')
        expect(refuseSecondPlanSubscription).toHaveBeenCalledWith(7, 'cus_old', { besides: ['sub_offer'] })
    })

    it('replaces the trial the workspace is on, ended only once the offer is its plan', async () => {
        Object.assign(workspaceRow, { stripe_customer_id: 'cus_old', stripe_subscription_id: 'sub_trial' })
        await claimPartnerOffer('cs_test_1')

        expect(refuseSecondPlanSubscription).toHaveBeenCalledWith(7, 'cus_old', { besides: ['sub_offer', 'sub_trial'] })
        expect(stripe.subscriptions.cancel).toHaveBeenCalledWith('sub_trial')
        expect(vi.mocked(applySubscriptionToWorkspace).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(stripe.subscriptions.cancel).mock.invocationCallOrder[0])
    })

    it('leaves a paid plan to the refusal, without ending it', async () => {
        workspaceRow.stripe_subscription_id = 'sub_paid'
        vi.mocked(stripe.subscriptions.retrieve).mockImplementation(async id => (id === 'sub_paid' ? { id: 'sub_paid', status: 'active' } : SUBSCRIPTION) as never)
        await claimPartnerOffer('cs_test_1')

        expect(refuseSecondPlanSubscription).toHaveBeenCalledWith(7, 'cus_offer', { besides: ['sub_offer'] })
        expect(stripe.subscriptions.cancel).not.toHaveBeenCalled()
    })

    // RER-1361: paid before the account existed, the offer's charge never reached the ads.
    it('stamps the first payment, rewards a referral and tells the ads about the offer charge the webhook could not place', async () => {
        await claimPartnerOffer('cs_test_1')
        expect(stripe.invoices.retrieve).toHaveBeenCalledWith('in_offer')
        expect(stampFirstPlanPayment).toHaveBeenCalledWith(expect.objectContaining({ id: 'in_offer' }))
        expect(rewardReferral).toHaveBeenCalledWith(expect.objectContaining({ id: 'in_offer' }))
        expect(reportPlanPaymentAdConversions).toHaveBeenCalledWith(expect.objectContaining({ id: 'in_offer' }))
    })

    it('runs every step again when the same workspace comes back, so a claim cut short finishes', async () => {
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue({ ...SUBSCRIPTION, metadata: { workspace_id: '7' } } as never)
        await claimPartnerOffer('cs_test_1')
        expect(stripe.customers.update).toHaveBeenCalledWith('cus_offer', { metadata: { workspace_id: '7' } })
        expect(db.writes('workspaces')).toEqual([expect.objectContaining({ payload: { stripe_customer_id: 'cus_offer' } })])
        expect(applySubscriptionToWorkspace).toHaveBeenCalled()
        expect(stampFirstPlanPayment).toHaveBeenCalledWith(expect.objectContaining({ id: 'in_offer' }))
        expect(reportPlanPaymentAdConversions).not.toHaveBeenCalled()
    })

    it('refuses the second of two workspaces racing for the same offer', async () => {
        vi.mocked(stripe.subscriptions.update).mockRejectedValue(Object.assign(new Error('Keys for idempotent requests can only be used with the same parameters'), { type: 'StripeIdempotencyError' }))
        await expect(claimPartnerOffer('cs_test_1')).rejects.toMatchObject({ code: 'offerAlreadyClaimed' })
        expect(applySubscriptionToWorkspace).not.toHaveBeenCalled()
    })

    it('refuses an offer that ended unclaimed', async () => {
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue({ ...SUBSCRIPTION, status: 'canceled' } as never)
        await expect(claimPartnerOffer('cs_test_1')).rejects.toMatchObject({ code: 'offerUnavailable' })
        expect(stripe.subscriptions.update).not.toHaveBeenCalled()
    })

    it('refuses an offer another workspace already claimed', async () => {
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue({ ...SUBSCRIPTION, metadata: { workspace_id: '9' } } as never)
        await expect(claimPartnerOffer('cs_test_1')).rejects.toMatchObject({ code: 'offerAlreadyClaimed' })
        expect(stripe.subscriptions.update).not.toHaveBeenCalled()
    })

    it('refuses a session that is not a paid offer', async () => {
        vi.mocked(stripe.checkout.sessions.retrieve).mockResolvedValue({ ...SESSION, payment_status: 'unpaid' } as never)
        await expect(claimPartnerOffer('cs_test_1')).rejects.toMatchObject({ code: 'offerNotFound' })

        vi.mocked(stripe.checkout.sessions.retrieve).mockResolvedValue({ ...SESSION, metadata: { kind: 'lifetime_deal' } } as never)
        await expect(claimPartnerOffer('cs_test_1')).rejects.toMatchObject({ code: 'offerNotFound' })

        await expect(claimPartnerOffer('pi_123')).rejects.toMatchObject({ code: 'offerNotFound' })
    })

    it('refuses a lifetime workspace, whose plan the subscription would overwrite', async () => {
        workspaceRow.plan = 'lifetime'
        await expect(claimPartnerOffer('cs_test_1')).rejects.toMatchObject({ code: 'lifetimePlan' })
        expect(stripe.subscriptions.update).not.toHaveBeenCalled()
    })

    it('refuses the anonymous visitor the proxy signed in', async () => {
        signedIn({ anonymous: true })
        await expect(claimPartnerOffer('cs_test_1')).rejects.toMatchObject({ code: 'notAuthenticated' })
        expect(stripe.checkout.sessions.retrieve).not.toHaveBeenCalled()
    })
})

describe('deliverPartnerOfferCheckout', () => {
    const paid = { ...SESSION, metadata: { ...SESSION.metadata, locale: 'fr' }, customer_details: { email: 'ada@acme.com' } }

    it('emails the claim link in the buyer language, and keeps their card for the renewals', async () => {
        await deliverPartnerOfferCheckout(paid as never)

        expect(adoptCheckoutPaymentMethodAsDefault).toHaveBeenCalledWith(paid, SUBSCRIPTION)
        expect(sendPartnerOfferEmail).toHaveBeenCalledWith({ to: 'ada@acme.com', partner: 'JoinSecret', months: 3, claimUrl: 'https://app.rerun.test/offer/claim?session_id=cs_test_1', locale: 'fr' })
    })

    it('ends an unclaimed offer a day before its first full-price renewal', async () => {
        await deliverPartnerOfferCheckout(paid as never)
        expect(stripe.subscriptions.update).toHaveBeenCalledTimes(1)
        expect(stripe.subscriptions.update).toHaveBeenCalledWith('sub_offer', { cancel_at: Date.UTC(2026, 3, 29, 10) / 1000, proration_behavior: 'none' })
    })

    it('takes the end back when the claim got there first', async () => {
        vi.mocked(stripe.subscriptions.update).mockResolvedValueOnce({ ...SUBSCRIPTION, metadata: { workspace_id: '7' } } as never)
        await deliverPartnerOfferCheckout(paid as never)
        expect(stripe.subscriptions.update).toHaveBeenLastCalledWith('sub_offer', { cancel_at: '' })
    })

    it('leaves an offer a workspace already claimed to run on', async () => {
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue({ ...SUBSCRIPTION, metadata: { workspace_id: '7' } } as never)
        await deliverPartnerOfferCheckout(paid as never)
        expect(stripe.subscriptions.update).not.toHaveBeenCalled()
    })

    it('sends nothing for a session that is not paid', async () => {
        await deliverPartnerOfferCheckout({ ...paid, payment_status: 'unpaid' } as never)
        expect(sendPartnerOfferEmail).not.toHaveBeenCalled()
    })

    it('throws when the email failed, so Stripe delivers the event again', async () => {
        vi.mocked(sendPartnerOfferEmail).mockResolvedValue({ ok: false, error: 'resend down' })
        await expect(deliverPartnerOfferCheckout(paid as never)).rejects.toThrow('resend down')
    })
})

describe('offerRenewsAt', () => {
    it('moves the anchor on by the offer months, its day held to the last of a shorter month', () => {
        expect(offerRenewsAt(ANCHOR, 3).toISOString()).toBe('2026-04-30T10:00:00.000Z')
        expect(offerRenewsAt(Date.UTC(2026, 10, 30, 8) / 1000, 3).toISOString()).toBe('2027-02-28T08:00:00.000Z')
        expect(offerRenewsAt(Date.UTC(2026, 11, 9, 8) / 1000, 3).toISOString()).toBe('2027-03-09T08:00:00.000Z')
    })
})
