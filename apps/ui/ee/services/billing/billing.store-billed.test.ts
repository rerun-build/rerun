// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { WORKSPACE_ID, useDb, resetBillingMocks } from './billing.harness'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { stripe } from '@/ee/lib/billing/stripe'
import { cancelSubscription, changePlan, claimRetentionOffer, createPlanCheckoutSession, getSubscriptionState } from '@/ee/services/billing'

beforeEach(resetBillingMocks)

// A plan the mobile app's store bills has one payer: Stripe never sells, changes, pauses nor cancels it.
describe('a plan billed by a store', () => {
    const SELECTION = { quantities: { linkedin_slot: 0, whatsapp_slot: 0, slack_slot: 0, telegram_slot: 0, storage_pack: 0 }, interval: 'monthly' } as const
    const STORE_ROW = { id: WORKSPACE_ID, name: 'Acme', plan: 'base', billing_provider: 'apple', subscription_status: 'trialing', trial_ends_at: '2026-12-23T00:00:00Z', stripe_customer_id: null, stripe_subscription_id: 'sub_old' }

    it('reads no Stripe plan, whatever the workspace once held there', async () => {
        useDb({ row: STORE_ROW })
        await expect(getSubscriptionState()).resolves.toBeNull()
        expect(stripe.subscriptions.retrieve).not.toHaveBeenCalled()
    })

    it('is sold no Stripe plan on top, before a customer is made for it', async () => {
        useDb({ row: STORE_ROW })
        await expect(createPlanCheckoutSession(SELECTION)).rejects.toThrow('This plan is billed through the App Store.')
        expect(stripe.customers.create).not.toHaveBeenCalled()
        expect(stripe.checkout.sessions.create).not.toHaveBeenCalled()
    })

    it('names Google Play for a plan bought on Android', async () => {
        useDb({ row: { ...STORE_ROW, billing_provider: 'google', subscription_status: 'active' } })
        await expect(changePlan({ ...SELECTION })).rejects.toThrow('This plan is billed through Google Play.')
        expect(stripe.subscriptions.update).not.toHaveBeenCalled()
    })

    it('is neither cancelled nor paused from the web', async () => {
        useDb({ row: { ...STORE_ROW, subscription_status: 'active' } })
        await expect(cancelSubscription({ reason: 'too_expensive', comeback: 'no', comment: '', check: 'skipped' } as never)).rejects.toThrow('This plan is billed through the App Store.')
        await expect(claimRetentionOffer(1 as never)).rejects.toThrow('This plan is billed through the App Store.')
        expect(stripe.subscriptions.update).not.toHaveBeenCalled()
        expect(stripe.subscriptions.cancel).not.toHaveBeenCalled()
    })

    it('is sold a Stripe plan again once the store subscription is over', async () => {
        useDb({ row: { ...STORE_ROW, subscription_status: 'canceled', stripe_customer_id: 'cus_1', stripe_subscription_id: null } })
        vi.mocked(stripe.subscriptions.list).mockResolvedValue({ data: [] } as never)
        vi.mocked(stripe.checkout.sessions.create).mockResolvedValue({ id: 'cs_1', client_secret: 'secret_1' } as never)
        vi.mocked(stripe.customers.retrieve).mockResolvedValue({ email: 'a@b.co' } as never)
        await expect(createPlanCheckoutSession(SELECTION)).resolves.toMatchObject({ trial: false })
    })
})
