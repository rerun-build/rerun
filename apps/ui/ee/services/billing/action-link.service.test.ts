import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stripe } from '@/ee/lib/billing/stripe'
import { createActionLinkToken, type ActionLinkAction } from '@/ee/lib/billing/action-link'
import { fakeSupabase, type SupabaseResult } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { reportActionLinkUsed } from '../billing-analytics.service'
import { planCheckoutParamsFor, startCardlessTrialFor } from './checkout'
import { readActionLink, runActionLink } from './action-link.service'
import { claimMoreTime, moreTimeClaimed, readMoreTimeOffer } from './more-time.service'
import { createCreditCheckoutSessionFor } from '../credit-purchase.service'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => import('@/test/request'))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/ee/lib/billing/stripe', async importOriginal => ({ ...(await importOriginal<typeof import('@/ee/lib/billing/stripe')>()), stripe: (await import('@/ee/test/stripe-fake')).fakeStripe() }))
vi.mock('@/lib/app-origin', () => ({ getAppOrigin: async () => 'https://app.rerun.test' }))
vi.mock('../billing-analytics.service', async importOriginal => ({ ...(await importOriginal<typeof import('../billing-analytics.service')>()), reportActionLinkUsed: vi.fn(async () => undefined) }))
vi.mock('./customer', () => ({ ensureStripeCustomerFor: vi.fn(async () => 'cus_1') }))
vi.mock('../credit-purchase.service', () => ({ createCreditCheckoutSessionFor: vi.fn(async () => 'https://checkout.stripe.test/credit') }))
vi.mock('./more-time.service', () => ({ readMoreTimeOffer: vi.fn(async () => ({ offered: false })), moreTimeClaimed: vi.fn(async () => false), claimMoreTime: vi.fn() }))
vi.mock('./checkout', async importOriginal => ({
    ...(await importOriginal<typeof import('./checkout')>()),
    planCheckoutParamsFor: vi.fn(async () => ({ mode: 'subscription', customer: 'cus_1', metadata: { workspace_id: '42' } })),
    startCardlessTrialFor: vi.fn(async () => true),
}))

const NOW = Date.now()

type Workspace = { subscription_status: string | null; stripe_subscription_id?: string | null; trial_ends_at?: string | null; organization_id?: string | null; plan?: string | null; billing_provider?: string | null }

function world(workspace: Workspace | null, { member = true }: { member?: boolean } = {}) {
    const tables: Record<string, SupabaseResult> = {
        workspaces: { data: workspace && { id: 42, name: 'Acme', plan: 'base', stripe_subscription_id: null, trial_ends_at: null, organization_id: null, ...workspace } },
        workspace_members: { data: member ? [{ user_id: 'user-1' }] : [] },
    }
    const db = withServiceRole(fakeSupabase(table => tables[table]))
    db.client.auth = { admin: { getUserById: async () => ({ data: { user: { email: 'ada@example.com' } }, error: null }) } } as never
    return db
}

const token = (action: ActionLinkAction, overrides: { workspaceId?: number; expiresAt?: number } = {}) => createActionLinkToken({ action, userId: 'user-1', workspaceId: 42, expiresAt: NOW + 60_000, ...overrides })

describe('the billing link of an email', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.stubEnv('UNSUBSCRIBE_SECRET', 'secret')
        vi.mocked(stripe.checkout.sessions.create).mockResolvedValue({ url: 'https://checkout.stripe.test/c' } as never)
    })
    afterEach(() => {
        vi.useRealTimers()
        vi.unstubAllEnvs()
    })

    it('offers its step to a workspace that still owes it', async () => {
        world({ subscription_status: 'canceled', trial_ends_at: '2026-12-01T00:00:00Z' })
        expect(await readActionLink(token('checkout'))).toEqual({ kind: 'ready', action: 'checkout', workspaceName: 'Acme' })
        world({ subscription_status: null })
        expect(await readActionLink(token('trial'))).toEqual({ kind: 'ready', action: 'trial', workspaceName: 'Acme' })
    })

    it('says the step is done once the plan is paid or the trial started', async () => {
        world({ subscription_status: 'active' })
        expect(await readActionLink(token('checkout'))).toEqual({ kind: 'done', action: 'checkout' })
        world({ subscription_status: 'trialing', trial_ends_at: '2026-12-20T00:00:00Z' })
        expect(await readActionLink(token('trial'))).toEqual({ kind: 'done', action: 'trial' })
    })

    it('opens nothing for an expired link, someone who left, or a workspace an organization runs', async () => {
        world({ subscription_status: null })
        expect(await readActionLink(token('trial', { expiresAt: NOW - 1 }))).toEqual({ kind: 'invalid' })
        world({ subscription_status: null }, { member: false })
        expect(await readActionLink(token('trial'))).toEqual({ kind: 'invalid' })
        world({ subscription_status: null, organization_id: 'org-1' })
        expect(await readActionLink(token('trial'))).toEqual({ kind: 'invalid' })
        expect(await runActionLink(token('trial'))).toBe(`https://app.rerun.test/go/${token('trial')}`)
        expect(startCardlessTrialFor).not.toHaveBeenCalled()
        expect(reportActionLinkUsed).not.toHaveBeenCalled()
    })

    it('starts the trial without a card, whatever the arm of the workspace', async () => {
        world({ subscription_status: null })
        expect(await runActionLink(token('trial'))).toBe('https://app.rerun.test/')
        expect(startCardlessTrialFor).toHaveBeenCalledWith(42, 'web', 'ada@example.com', {})
    })

    it('marks the trial the link of an email starts', async () => {
        world({ subscription_status: null })
        await runActionLink(token('trial'), undefined, 'card_abandoned_24h')
        expect(startCardlessTrialFor).toHaveBeenCalledWith(42, 'web', 'ada@example.com', { source: 'action_link' })
    })

    it('reports the step once it went through, with the email it came from, dated before the trial it starts', async () => {
        vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
        world({ subscription_status: null })
        vi.mocked(startCardlessTrialFor).mockImplementationOnce(async () => {
            vi.setSystemTime(NOW + 5_000)
            return true
        })
        await runActionLink(token('trial'), undefined, 'card_abandoned_24h')
        expect(reportActionLinkUsed).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ action: 'trial', userId: 'user-1', workspaceId: 42 }), new Date(NOW), 'card_abandoned_24h')
    })

    it('reports nothing for a step that failed or that is behind the workspace', async () => {
        world({ subscription_status: null })
        vi.mocked(startCardlessTrialFor).mockRejectedValueOnce(new Error('every machine is taken'))
        await expect(runActionLink(token('trial'))).rejects.toThrow('every machine is taken')
        world({ subscription_status: 'active' })
        expect(await runActionLink(token('checkout'))).toBe('https://app.rerun.test/')
        expect(reportActionLinkUsed).not.toHaveBeenCalled()
    })

    it('marks the subscription the checkout opens, and keeps the email of the link for a second click', async () => {
        world({ subscription_status: null })
        await runActionLink(token('checkout'), undefined, 'trial_ended')
        expect(planCheckoutParamsFor).toHaveBeenCalledWith(42, 'cus_1', { source: 'action_link' })
        expect(stripe.checkout.sessions.create).toHaveBeenCalledWith(expect.objectContaining({ cancel_url: `https://app.rerun.test/go/${token('checkout')}?em=trial_ended` }))
    })

    it('leaves the mark out of the checkout the mobile app opens, which no email wrote', async () => {
        world({ subscription_status: null })
        await runActionLink(token('checkout'))
        expect(planCheckoutParamsFor).toHaveBeenCalledWith(42, 'cus_1', {})
    })

    it('asks a trial running without a card for one, on the subscription it already has', async () => {
        world({ subscription_status: 'trialing', stripe_subscription_id: 'sub_1', trial_ends_at: '2026-12-20T00:00:00Z' })
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue({ default_payment_method: null, customer: 'cus_1' } as never)
        vi.mocked(stripe.customers.retrieve).mockResolvedValue({ invoice_settings: { default_payment_method: null } } as never)

        expect(await runActionLink(token('checkout'))).toBe('https://checkout.stripe.test/c')
        expect(stripe.checkout.sessions.create).toHaveBeenCalledWith(expect.objectContaining({ mode: 'setup', customer: 'cus_1', metadata: expect.objectContaining({ workspace_id: '42', subscription_id: 'sub_1' }) }))
        expect(planCheckoutParamsFor).not.toHaveBeenCalled()
    })

    it("sells the plan on Stripe's page to a lapsed workspace, with the consent the app's checkbox would take", async () => {
        world({ subscription_status: 'canceled', trial_ends_at: '2026-12-01T00:00:00Z' })

        expect(await runActionLink(token('checkout'))).toBe('https://checkout.stripe.test/c')
        expect(stripe.checkout.sessions.create).toHaveBeenCalledWith(expect.objectContaining({ consent_collection: { terms_of_service: 'required' }, cancel_url: `https://app.rerun.test/go/${token('checkout')}` }))
    })

    it('sends a declined payment to its open invoice', async () => {
        world({ subscription_status: 'past_due', stripe_subscription_id: 'sub_1', trial_ends_at: '2026-11-01T00:00:00Z' })
        vi.mocked(stripe.invoices.list).mockResolvedValue({ data: [{ hosted_invoice_url: 'https://invoice.stripe.test/i' }] } as never)

        expect(await runActionLink(token('checkout'))).toBe('https://invoice.stripe.test/i')
    })

    it('has nothing to pay on the web for a plan a store bills', async () => {
        world({ subscription_status: 'trialing', billing_provider: 'apple', stripe_subscription_id: 'sub_old', trial_ends_at: '2026-12-23T00:00:00Z' })
        expect(await readActionLink(token('checkout'))).toEqual({ kind: 'done', action: 'checkout' })
        expect(await runActionLink(token('checkout'))).toBe('https://app.rerun.test/')
        expect(stripe.checkout.sessions.create).not.toHaveBeenCalled()
    })

    describe('the credit link the mobile app opens in the United States', () => {
        it("sells the web's packs, the 200 and 500 dollar ones included, to a plan a store bills too", async () => {
            world({ subscription_status: 'active', billing_provider: 'apple' })
            expect(await readActionLink(token('credit'))).toEqual({ kind: 'ready', action: 'credit', workspaceName: 'Acme', currency: 'usd' })
            expect(await runActionLink(token('credit'), 50)).toBe('https://checkout.stripe.test/credit')
            expect(createCreditCheckoutSessionFor).toHaveBeenCalledWith(42, 'cus_1', 50, 'usd', `https://app.rerun.test/go/${token('credit')}`)
        })

        it('sells no pack the page does not show', async () => {
            world({ subscription_status: 'active' })
            await expect(runActionLink(token('credit'), 7)).rejects.toThrow()
            await expect(runActionLink(token('credit'))).rejects.toThrow()
            expect(createCreditCheckoutSessionFor).not.toHaveBeenCalled()
        })
    })

    describe('the three more days of a trial', () => {
        const trialing = { subscription_status: 'trialing', stripe_subscription_id: 'sub_1', trial_ends_at: '2026-12-20T00:00:00Z' }

        it('offers them while the offer applies, and adds them on the click, back to its own page', async () => {
            world(trialing)
            vi.mocked(readMoreTimeOffer).mockResolvedValue({ offered: true, days: 3, endsAt: '2026-12-20T00:00:00Z', tier: 'regular' })
            expect(await readActionLink(token('more_time'))).toEqual({ kind: 'ready', action: 'more_time', workspaceName: 'Acme', light: false })
            expect(await runActionLink(token('more_time'))).toBe(`https://app.rerun.test/go/${token('more_time')}`)
            expect(claimMoreTime).toHaveBeenCalledWith(42, 'user-1')
        })

        it('tells someone who has not seen enough yet that the trial gets more days, without the praise', async () => {
            world(trialing)
            vi.mocked(readMoreTimeOffer).mockResolvedValue({ offered: true, days: 3, endsAt: '2026-12-20T00:00:00Z', tier: 'light' })
            expect(await readActionLink(token('more_time'))).toEqual({ kind: 'ready', action: 'more_time', workspaceName: 'Acme', light: true })
        })

        it('says they are added once taken, and that the link no longer works once the offer ended untaken', async () => {
            world(trialing)
            vi.mocked(readMoreTimeOffer).mockResolvedValue({ offered: false })
            vi.mocked(moreTimeClaimed).mockResolvedValueOnce(true)
            expect(await readActionLink(token('more_time'))).toEqual({ kind: 'done', action: 'more_time' })
            expect(await readActionLink(token('more_time'))).toEqual({ kind: 'invalid' })
            expect(claimMoreTime).not.toHaveBeenCalled()
        })
    })
})
