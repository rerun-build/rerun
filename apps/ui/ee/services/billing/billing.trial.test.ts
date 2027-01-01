// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { m, PERIOD_END, useDb, sub, resetBillingMocks } from './billing.harness'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { stripe } from '@/ee/lib/billing/stripe'
import { trialArm } from '@/ee/lib/billing/trial-experiment'
import { CURRENCY_COOKIE, TRIAL_DAYS } from '@rerun/contracts'
import { extendTrial, startCardlessTrial } from '@/ee/services/billing'
import { planCheckoutParamsFor, startCardlessTrialFor } from '@/ee/services/billing/checkout'
import { withRequest } from '@/test/request'
import { fakeSupabase, writeMethodOf } from '@/test/supabase-fake'

beforeEach(() => {
    resetBillingMocks()
    withRequest()
})

describe('startCardlessTrial', () => {
    const ids = Array.from({ length: 200 }, (_, i) => i + 1)
    const cardlessId = ids.find(id => trialArm(id) === 'cardless')!
    const cardId = ids.find(id => trialArm(id) === 'card')!
    const freshWorkspace = { id: cardlessId, name: 'Acme', trial_ends_at: null, subscription_status: null, stripe_customer_id: 'cus_1', stripe_subscription_id: null, current_period_end: null, rerun_budget_micros: 0 }

    beforeEach(() => {
        m.requireWorkspaceId.mockResolvedValue(cardlessId)
        vi.mocked(stripe.subscriptions.list).mockResolvedValue({ data: [] } as never)
        vi.mocked(stripe.subscriptions.create).mockResolvedValue(sub({ status: 'trialing', trial_end: PERIOD_END, metadata: { workspace_id: String(cardlessId), plan: 'base' } }) as never)
    })

    it('refuses an anonymous session without reading the workspace', async () => {
        m.getServerSession.mockResolvedValue({ session: { email: null, is_anonymous: true } })
        await expect(startCardlessTrial()).resolves.toBe(false)
        expect(m.requireWorkspaceId).not.toHaveBeenCalled()
    })

    it('answers true without a second subscription when the workspace is already entitled', async () => {
        useDb({ row: { ...freshWorkspace, subscription_status: 'past_due' } })
        await expect(startCardlessTrial()).resolves.toBe(true)
        expect(stripe.subscriptions.create).not.toHaveBeenCalled()
    })

    it('refuses a workspace whose trial is spent', async () => {
        useDb({ row: { ...freshWorkspace, trial_ends_at: '2026-09-01T00:00:00Z', subscription_status: 'canceled' } })
        await expect(startCardlessTrial()).resolves.toBe(false)
        expect(stripe.subscriptions.create).not.toHaveBeenCalled()
    })

    it('sends the card arm of the experiment to the card checkout', async () => {
        m.requireWorkspaceId.mockResolvedValue(cardId)
        useDb({ row: { ...freshWorkspace, id: cardId } })
        await expect(startCardlessTrial()).resolves.toBe(false)
        expect(stripe.subscriptions.create).not.toHaveBeenCalled()
    })

    it('starts the card arm without a card from the app, which sells nothing', async () => {
        m.requireWorkspaceId.mockResolvedValue(cardId)
        useDb({ row: { ...freshWorkspace, id: cardId } })
        await expect(startCardlessTrial('ios')).resolves.toBe(true)
        expect(stripe.subscriptions.create).toHaveBeenCalledWith(expect.objectContaining({ trial_settings: { end_behavior: { missing_payment_method: 'cancel' } }, metadata: expect.objectContaining({ workspace_id: String(cardId), origin: 'ios' }) }), { idempotencyKey: `cardless-trial-ws-${cardId}-usd` })
    })

    it('still refuses a spent trial from the app', async () => {
        useDb({ row: { ...freshWorkspace, trial_ends_at: '2026-09-01T00:00:00Z', subscription_status: 'canceled' } })
        await expect(startCardlessTrial('ios')).resolves.toBe(false)
        expect(stripe.subscriptions.create).not.toHaveBeenCalled()
    })

    it('refuses a trial while every machine is taken', async () => {
        useDb({ row: freshWorkspace })
        m.resolveEngineWaitlist.mockResolvedValue(true)
        await expect(startCardlessTrial()).rejects.toThrow(/Every machine is taken/)
        expect(stripe.subscriptions.create).not.toHaveBeenCalled()
    })

    it('refuses a second plan subscription found on the customer', async () => {
        useDb({ row: freshWorkspace })
        vi.mocked(stripe.subscriptions.list).mockResolvedValue({ data: [sub({ id: 'sub_live', status: 'past_due' })] } as never)
        await expect(startCardlessTrial()).rejects.toThrow(/already has a subscription/)
        expect(stripe.subscriptions.create).not.toHaveBeenCalled()
    })

    it('creates a usd trial that cancels without a card, idempotent per workspace', async () => {
        const db = useDb({ row: freshWorkspace })
        m.affiliateReferralMetadata.mockResolvedValue({ affonso_referral: 'ref_1' })

        await expect(startCardlessTrial()).resolves.toBe(true)

        expect(stripe.subscriptions.create).toHaveBeenCalledWith(
            expect.objectContaining({
                customer: 'cus_1',
                items: [{ price: 'price_base', quantity: 1 }],
                currency: 'usd',
                trial_period_days: TRIAL_DAYS,
                trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
                automatic_tax: { enabled: false },
                metadata: { workspace_id: String(cardlessId), plan: 'base', origin: 'web', affonso_referral: 'ref_1' },
            }),
            { idempotencyKey: `cardless-trial-ws-${cardlessId}-usd` },
        )
        expect(db.updates()).toContainEqual(expect.objectContaining({ subscription_status: 'trialing', stripe_subscription_id: 'sub_1' }))
    })

    it('starts in the currency the person picked when nothing is billed yet', async () => {
        useDb({ row: freshWorkspace })
        withRequest({ cookies: { [CURRENCY_COOKIE]: 'eur' } })

        await expect(startCardlessTrial()).resolves.toBe(true)

        expect(stripe.subscriptions.create).toHaveBeenCalledWith(expect.objectContaining({ currency: 'eur' }), { idempotencyKey: `cardless-trial-ws-${cardlessId}-eur` })
    })

    it('keeps the currency of a template already billed over the one the person picked', async () => {
        useDb({ row: freshWorkspace })
        withRequest({ cookies: { [CURRENCY_COOKIE]: 'eur' } })
        vi.mocked(stripe.subscriptions.list).mockResolvedValue({ data: [sub({ id: 'sub_template', status: 'active', currency: 'usd', metadata: { kind: 'template_purchase' } })] } as never)

        await expect(startCardlessTrial()).resolves.toBe(true)

        expect(stripe.subscriptions.create).toHaveBeenCalledWith(expect.objectContaining({ currency: 'usd' }), { idempotencyKey: `cardless-trial-ws-${cardlessId}-usd` })
    })

    it('carries how the owner reached Rerun, first and last touch, without an empty key', async () => {
        useDb({ row: { ...freshWorkspace, attribution: { first: { utm_source: 'meta', utm_content: 'ad_b', fbclid: 'abc123' }, last: { utm_source: 'google', gclid: 'g1', utm_term: 'dropped' } } } })

        await expect(startCardlessTrial()).resolves.toBe(true)

        expect(vi.mocked(stripe.subscriptions.create).mock.calls[0][0]!.metadata).toEqual({
            workspace_id: String(cardlessId),
            plan: 'base',
            origin: 'web',
            first_utm_source: 'meta',
            first_utm_content: 'ad_b',
            first_fbclid: 'abc123',
            last_utm_source: 'google',
            last_gclid: 'g1',
        })
    })

    it('keeps the mark of the link that started it, under the same idempotency key', async () => {
        useDb({ row: freshWorkspace })
        await expect(startCardlessTrialFor(cardlessId, 'web', 'ada@example.com', { source: 'action_link' })).resolves.toBe(true)
        expect(stripe.subscriptions.create).toHaveBeenCalledWith(
            expect.objectContaining({ metadata: { workspace_id: String(cardlessId), plan: 'base', origin: 'web', source: 'action_link' } }),
            { idempotencyKey: `cardless-trial-ws-${cardlessId}-usd` },
        )
    })

    it('puts the same mark on the subscription a checkout opens', async () => {
        useDb({ row: freshWorkspace })
        const params = await planCheckoutParamsFor(cardlessId, 'cus_1', { source: 'action_link' })
        expect(params.subscription_data?.metadata).toEqual({ workspace_id: String(cardlessId), plan: 'base', source: 'action_link' })
    })
})

describe('extendTrial', () => {
    const DAY = 86_400
    const TRIAL_END = 1_000_000
    let leased: boolean

    beforeEach(() => {
        leased = true
        const fake = fakeSupabase((table, calls) => (table === 'workspaces' && writeMethodOf(calls) === 'update' ? { data: leased ? [{ id: 42 }] : [], error: null } : undefined))
        m.createServiceRoleClient.mockReturnValue(fake.client)
    })

    it('pushes the trial end back by whole days, idempotently', async () => {
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(sub({ status: 'trialing', trial_start: TRIAL_END - 5 * DAY, trial_end: TRIAL_END }) as never)
        await expect(extendTrial(42, 'sub_1', 2, 'extend-1')).resolves.toBe(true)
        expect(stripe.subscriptions.update).toHaveBeenCalledWith('sub_1', { trial_end: TRIAL_END + 2 * DAY, proration_behavior: 'none' }, { idempotencyKey: 'extend-1' })
    })

    it('has nothing to extend outside a trial', async () => {
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(sub({ status: 'active', trial_start: TRIAL_END - 5 * DAY, trial_end: TRIAL_END }) as never)
        await expect(extendTrial(42, 'sub_1', 2, 'extend-1')).resolves.toBe(false)
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(sub({ status: 'trialing', trial_end: null }) as never)
        await expect(extendTrial(42, 'sub_1', 2, 'extend-1')).resolves.toBe(false)
        expect(stripe.subscriptions.update).not.toHaveBeenCalled()
    })

    it("keeps under the ten days every extension shares, counted on Stripe's dates", async () => {
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(sub({ status: 'trialing', trial_start: TRIAL_END - 9 * DAY, trial_end: TRIAL_END }) as never)
        await expect(extendTrial(42, 'sub_1', 2, 'extend-1')).resolves.toBe(false)
        expect(stripe.subscriptions.update).not.toHaveBeenCalled()
    })

    it('leaves its days for the next attempt while another extension runs', async () => {
        leased = false
        await expect(extendTrial(42, 'sub_1', 2, 'extend-1')).resolves.toBe(false)
        expect(stripe.subscriptions.retrieve).not.toHaveBeenCalled()
    })
})
