import type Stripe from 'stripe'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { iso, m, PERIOD_END, resetBillingMocks, sub, useDb as fakeDb } from './billing.harness'
import { stripe } from '@/ee/lib/billing/stripe'
import { changePlanCurrency } from '.'

const plan = (over: Record<string, unknown> = {}) => {
    const held = sub({
        currency: 'usd',
        default_payment_method: 'pm_1',
        items: [
            { price: 'price_base', quantity: 1 },
            { price: 'price_linkedin_slot', quantity: 2 },
        ],
        ...over,
    })
    for (const item of held.items.data) Object.assign(item, { metadata: {}, price: { ...item.price, active: true, product: `prod_${item.price.id}` } })
    return held
}

const previewed = (base: number, slots: number) => ({
    lines: {
        data: [
            { amount: base, pricing: { price_details: { price: 'price_base' } } },
            { amount: slots, pricing: { price_details: { price: 'price_linkedin_slot' } } },
        ],
    },
})

function givenPlan(held: Stripe.Subscription) {
    vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(held as never)
    return fakeDb({ row: { stripe_subscription_id: held.id, subscription_status: held.status, billing_provider: 'stripe', stripe_customer_id: 'cus_1', current_period_end: iso(PERIOD_END) } })
}

beforeEach(() => {
    resetBillingMocks()
    vi.mocked(stripe.customers.retrieve).mockResolvedValue({ address: { country: 'FR' } } as never)
    vi.mocked(stripe.invoices.createPreview).mockImplementation((async (params: Stripe.InvoiceCreatePreviewParams) => (params.currency === 'eur' ? previewed(2700, 1700) : previewed(2900, 1800))) as never)
    vi.mocked(stripe.invoiceItems.list).mockResolvedValue({ data: [] } as never)
    vi.mocked(stripe.subscriptions.list).mockResolvedValue({ data: [] } as never)
    vi.mocked(stripe.subscriptions.cancel).mockResolvedValue({} as never)
    vi.mocked(stripe.subscriptions.create).mockImplementation((async (params: Stripe.SubscriptionCreateParams) => ({ ...plan(), id: 'sub_2', currency: params.currency, metadata: params.metadata })) as never)
})

describe('changePlanCurrency', () => {
    it('opens the same plan in euros on the day the paid period ends, charging nothing', async () => {
        const db = givenPlan(plan())
        await changePlanCurrency('eur')

        expect(stripe.subscriptions.update).toHaveBeenCalledWith('sub_1', { metadata: { replaced_for_currency: 'eur' } })
        expect(stripe.subscriptions.cancel).toHaveBeenCalledExactlyOnceWith('sub_1', { prorate: false, invoice_now: false }, expect.anything())
        expect(vi.mocked(stripe.subscriptions.create).mock.calls).toHaveLength(1)
        expect(vi.mocked(stripe.subscriptions.create).mock.calls[0][0]).toMatchObject({
            customer: 'cus_1',
            currency: 'eur',
            billing_cycle_anchor: PERIOD_END,
            proration_behavior: 'none',
            default_payment_method: 'pm_1',
            automatic_tax: { enabled: true },
            items: [
                { price: 'price_base', quantity: 1, metadata: { paid_until: String(PERIOD_END), paid_cents: '2700', paid_quantity: '1' } },
                { price: 'price_linkedin_slot', quantity: 2, metadata: { paid_cents: '1700', paid_quantity: '2' } },
            ],
            metadata: { workspace_id: '7', replaces_subscription: 'sub_1', currency_switched_from: 'usd', currency_switched_until: iso(PERIOD_END) },
        })
        expect(db.updates()).toContainEqual(expect.objectContaining({ stripe_subscription_id: 'sub_2', billing_currency: 'eur' }))
    })

    it('gives no new month of credit', async () => {
        const db = givenPlan(plan())
        await changePlanCurrency('eur')
        for (const update of db.updates()) expect(update).not.toHaveProperty('rerun_used_micros')
    })

    it('keeps the end of a running trial', async () => {
        givenPlan(plan({ status: 'trialing', trial_start: PERIOD_END - 432_000, trial_end: PERIOD_END, trial_settings: { end_behavior: { missing_payment_method: 'pause' } } }))
        await changePlanCurrency('eur')
        const params = vi.mocked(stripe.subscriptions.create).mock.calls[0][0]!
        expect(params).toMatchObject({ trial_end: PERIOD_END, trial_settings: { end_behavior: { missing_payment_method: 'pause' } } })
        expect(params).not.toHaveProperty('billing_cycle_anchor')
        expect(params.items![0].metadata).toEqual({})
    })

    it('does nothing when the plan is already in that currency', async () => {
        givenPlan(plan({ currency: 'eur' }))
        await changePlanCurrency('eur')
        expect(stripe.subscriptions.cancel).not.toHaveBeenCalled()
    })

    it.each<[string, () => void]>([
        ['a declined invoice', () => givenPlan(plan({ latest_invoice: { status: 'open' } }))],
        ['a balance in dollars', () => givenPlan(plan({ customer: { id: 'cus_1', invoice_credit_balance: { usd: -2900 } } }))],
        [
            'a charge waiting in dollars',
            () => {
                givenPlan(plan())
                vi.mocked(stripe.invoiceItems.list).mockResolvedValue({ data: [{ currency: 'usd' }] } as never)
            },
        ],
        [
            'another running subscription',
            () => {
                givenPlan(plan())
                vi.mocked(stripe.subscriptions.list).mockResolvedValue({
                    data: [
                        { id: 'sub_1', status: 'active' },
                        { id: 'sub_other', status: 'active' },
                    ],
                } as never)
            },
        ],
    ])('refuses under %s, with nothing touched', async (_reason, given) => {
        given()
        await expect(changePlanCurrency('eur')).rejects.toMatchObject({ code: 'currencyLocked' })
        expect(stripe.subscriptions.update).not.toHaveBeenCalled()
        expect(stripe.subscriptions.cancel).not.toHaveBeenCalled()
    })

    it('stops before the cancellation when a price has no amount in euros', async () => {
        givenPlan(plan())
        vi.mocked(stripe.invoices.createPreview).mockRejectedValue(new Error('no eur option'))
        await expect(changePlanCurrency('eur')).rejects.toThrow('no eur option')
        expect(stripe.subscriptions.cancel).not.toHaveBeenCalled()
    })

    it('takes its mark off when Stripe refuses the cancellation', async () => {
        givenPlan(plan())
        vi.mocked(stripe.subscriptions.cancel).mockRejectedValue(new Error('down'))
        await expect(changePlanCurrency('eur')).rejects.toThrow('down')
        expect(stripe.subscriptions.update).toHaveBeenLastCalledWith('sub_1', { metadata: { replaced_for_currency: '' } })
        expect(stripe.subscriptions.create).not.toHaveBeenCalled()
    })

    it('opens the plan again in dollars when Stripe refuses it in euros', async () => {
        const db = givenPlan(plan())
        vi.mocked(stripe.subscriptions.create).mockRejectedValueOnce(new Error('refused'))
        await expect(changePlanCurrency('eur')).rejects.toMatchObject({ code: 'currencyChangeFailed' })
        const restored = vi.mocked(stripe.subscriptions.create).mock.calls[1][0]!
        expect(restored).toMatchObject({ currency: 'usd', billing_cycle_anchor: PERIOD_END, items: [{ metadata: { paid_cents: '2900' } }, { metadata: { paid_cents: '1800' } }] })
        expect(restored.metadata).not.toHaveProperty('currency_switched_from')
        expect(db.updates()).toContainEqual(expect.objectContaining({ stripe_subscription_id: 'sub_2', billing_currency: 'usd' }))
    })

    it('ends the plan and says so when neither opens', async () => {
        const held = plan()
        const db = givenPlan(held)
        vi.mocked(stripe.subscriptions.create).mockRejectedValue(new Error('refused'))
        vi.mocked(stripe.subscriptions.cancel).mockImplementation((async () => {
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue({ ...held, status: 'canceled' } as never)
        }) as never)
        await expect(changePlanCurrency('eur')).rejects.toMatchObject({ code: 'currencyChangeLost' })
        expect(db.updates()).toContainEqual(expect.objectContaining({ subscription_status: 'canceled' }))
    })

    it('waits for a change already running', async () => {
        givenPlan(plan())
        m.createServiceRoleClient.mockReturnValue({ from: () => ({ update: () => ({ eq: () => ({ or: () => ({ select: async () => ({ data: [], error: null }) }) }) }) }) })
        await expect(changePlanCurrency('eur')).rejects.toMatchObject({ code: 'currencyChangeBusy' })
    })
})
