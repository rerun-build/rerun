import type Stripe from 'stripe'
import { whiteLabelMonthlyCents, whiteLabelStripeTiers } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CLIENT, organizationContext, organizationRow, organizationWorld, workspaceRow, type OrganizationWorld } from '@/ee/test/organization-world'
import type { FakeStripe } from '@/ee/test/stripe-fake'
import { withServiceRole } from '@/test/service-role'

const mocks = vi.hoisted(() => ({
    stripe: null as unknown as FakeStripe,
    updateWithPayment: vi.fn(async () => null as string | null),
    currencyLock: vi.fn(async () => null as string | null),
    replaceInCurrency: vi.fn(),
    sendEmail: vi.fn(async () => ({ ok: true, id: 'email' })),
    archive: vi.fn(async () => {}),
    restore: vi.fn(async () => {}),
    sync: vi.fn(async () => {}),
}))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/session/getServerSession', () => ({ getSessionIdentity: vi.fn() }))
vi.mock('@/ee/lib/billing/stripe', async importOriginal => ({
    ...(await importOriginal<object>()),
    get stripe() {
        return mocks.stripe
    },
    subscriptionOfInvoice: async () => mocks.stripe.subscriptions.retrieve('sub_1'),
}))
vi.mock('@/ee/services/billing', () => ({ updateWithPayment: mocks.updateWithPayment, savedCard: () => null, CURRENCY_LOCK_EXPAND: [], currencyLock: mocks.currencyLock, replaceInCurrency: mocks.replaceInCurrency }))
vi.mock('@/app/api/_services/email.service', () => ({ sendOrganizationBillingEmail: mocks.sendEmail }))
vi.mock('@/lib/email/recipient', async () => {
    const { EMAILS } = await import('@/ee/test/organization-world')
    return { loadEmailRecipient: async (_supabase: unknown, userId: string) => (EMAILS[userId] ? { email: EMAILS[userId] } : null) }
})
vi.mock('@/lib/i18n/recipient-locale', () => ({ recipientLocale: async () => 'en' }))
vi.mock('@/lib/i18n/request-locale', () => ({ requestLocale: async () => 'en', requestTimeZone: async () => undefined }))
vi.mock('next/headers', () => import('@/test/request'))
vi.mock('@/lib/app-origin', () => ({ getAppOrigin: async () => 'https://app.test' }))
vi.mock('@rerun/cloud/organizations', () => ({ ORGANIZATIONS_ENABLED: true }))
vi.mock('@rerun/cloud/organizations.server', () => ({
    announceNewOrganization: vi.fn(async () => {}),
    archiveOrganizationMachine: mocks.archive,
    restoreOrganizationMachine: mocks.restore,
    readOrganizationMachine: vi.fn(async () => null),
    readOrganizationMachines: vi.fn(async () => new Map()),
}))
vi.mock('@rerun/cloud/account', () => ({ destroyWorkspaceMachine: vi.fn(async () => {}), subscriptionStillCharges: async () => false }))
vi.mock('@/trigger/sync-agent-activation', () => ({ requestAgentActivationSync: mocks.sync }))

const billing = await import('./organization-billing.service')
const notices = await import('./organization-billing-notices.service')
const { fakeStripe } = await import('@/ee/test/stripe-fake')

const PRICE = 'price_white_label'
const PERIOD_END = Date.UTC(2027, 0, 1) / 1000

let world: OrganizationWorld

function subscription(overrides: Partial<Stripe.Subscription> & { quantity?: number } = {}): Stripe.Subscription {
    const { quantity = 10, ...rest } = overrides
    return {
        id: 'sub_1',
        object: 'subscription',
        customer: 'cus_1',
        status: 'active',
        currency: 'usd',
        metadata: { kind: 'organization_subscription' },
        cancel_at: null,
        cancel_at_period_end: false,
        pending_update: null,
        latest_invoice: 'in_1',
        items: { data: [{ id: 'si_1', quantity, price: { id: PRICE, currency: 'usd', billing_scheme: 'tiered', tiers: whiteLabelStripeTiers() }, current_period_end: PERIOD_END }] },
        ...rest,
    } as unknown as Stripe.Subscription
}

function paidOrganization(overrides: Record<string, unknown> = {}) {
    return organizationRow({ billing: 'stripe', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', subscription_status: 'active', max_workspaces: 10, ...overrides })
}

function open(organization = paidOrganization(), workspaces = [workspaceRow(CLIENT, { name: 'Acme' })]) {
    world = organizationWorld({ organizations: [organization], workspaces })
    withServiceRole(world)
}

const organization = () => world.rows('organizations')[0]!
const ctx = () => organizationContext(world)
// Stripe's event, with the subscription as Stripe now answers it.
const applied = (live: Stripe.Subscription, event = live) => {
    mocks.stripe.subscriptions.retrieve.mockResolvedValue(live)
    return billing.applyOrganizationSubscription(event)
}

beforeEach(() => {
    vi.clearAllMocks()
    process.env.STRIPE_PRICE_WHITE_LABEL_MONTHLY = PRICE
    mocks.stripe = fakeStripe()
    open()
})

describe('keeping the subscription in step', () => {
    it('writes the quantity, the status and the end of the period', async () => {
        await applied(subscription({ quantity: 14, status: 'past_due' }))
        expect(organization()).toMatchObject({ max_workspaces: 14, subscription_status: 'past_due', current_period_end: new Date(PERIOD_END * 1000).toISOString(), cancel_at: null })
    })

    it('says when a cancellation takes effect', async () => {
        await applied(subscription({ cancel_at_period_end: true }))
        expect(organization().cancel_at).toBe(new Date(PERIOD_END * 1000).toISOString())
    })

    it('writes what Stripe says now, not what a late event said', async () => {
        await applied(subscription({ quantity: 14 }), subscription({ quantity: 6 }))
        expect(organization()).toMatchObject({ max_workspaces: 14, scheduled_seats: null })
    })

    it('leaves alone a subscription no organization holds yet', async () => {
        await applied(subscription({ id: 'sub_other', quantity: 40 }))
        expect(organization().max_workspaces).toBe(10)
    })

    it('suspends the organization once when Stripe gives up, and dates the end once', async () => {
        await applied(subscription({ status: 'unpaid' }))
        const endedAt = organization().ended_at
        expect(organization()).toMatchObject({ status: 'suspended', suspended_by: 'billing', subscription_status: 'unpaid' })
        expect(endedAt).toEqual(expect.any(String))
        expect(world.rows('workspaces').find(row => row.id === CLIENT)).toMatchObject({ subscription_status: 'canceled' })
        expect(mocks.archive).toHaveBeenCalledExactlyOnceWith(CLIENT)
        expect(mocks.sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'suspended', organizationName: 'Nordlys' }))

        await billing.endOrganizationSubscription(subscription({ status: 'canceled' }))
        expect(organization().ended_at).toBe(endedAt)
        expect(mocks.archive).toHaveBeenCalledTimes(1)
    })

    it('announces no lower count once the subscription ended', async () => {
        const scheduled = { max_workspaces: 10, scheduled_seats: 6, current_period_end: new Date(PERIOD_END * 1000).toISOString() }
        open(paidOrganization(scheduled))
        await applied(subscription({ status: 'canceled', quantity: 6 }))
        expect(organization()).toMatchObject({ max_workspaces: 10, scheduled_seats: null })

        open(paidOrganization(scheduled))
        await billing.endOrganizationSubscription(subscription({ status: 'canceled', quantity: 6 }))
        expect(organization()).toMatchObject({ max_workspaces: 10, scheduled_seats: null })
    })

    it('reopens what the billing suspended once the invoice is paid', async () => {
        await applied(subscription({ status: 'unpaid' }))
        await applied(subscription({ status: 'active' }))
        expect(organization()).toMatchObject({ status: 'active', suspended_by: null, ended_at: null })
        expect(world.rows('workspaces').find(row => row.id === CLIENT)).toMatchObject({ subscription_status: 'active' })
        expect(mocks.restore).toHaveBeenCalledWith(CLIENT)
    })

    it('never reopens an organization Rerun suspended by hand', async () => {
        open(paidOrganization({ status: 'suspended' }))
        await applied(subscription({ status: 'active' }))
        expect(organization().status).toBe('suspended')
        expect(mocks.restore).not.toHaveBeenCalled()
    })

    it('nor once its subscription ended and was paid again', async () => {
        open(paidOrganization({ status: 'suspended', suspended_by: 'rerun' }))
        await applied(subscription({ status: 'unpaid' }))
        expect(organization()).toMatchObject({ status: 'suspended', suspended_by: 'rerun', ended_at: expect.any(String) })
        await applied(subscription({ status: 'active' }))
        expect(organization()).toMatchObject({ status: 'suspended', suspended_by: 'rerun', ended_at: null })
        expect(mocks.restore).not.toHaveBeenCalled()
    })

    it('sells no new subscription to an organization Rerun holds', async () => {
        open(paidOrganization({ status: 'suspended', suspended_by: 'rerun', subscription_status: 'canceled', ended_at: '2026-11-01T00:00:00.000Z' }))
        await expect(billing.createOrganizationRenewalCheckout(ctx(), 10, 'usd')).rejects.toMatchObject({ code: 'organizationSuspended' })
        expect(mocks.stripe.checkout.sessions.create).not.toHaveBeenCalled()
    })

    it('renews the Pro apps accounts its workspaces were given along with them', async () => {
        open(paidOrganization({ subscription_status: 'canceled', ended_at: '2026-11-01T00:00:00.000Z' }))
        world.rows('workspace_apps').push({ workspace_id: CLIENT, app_slug: 'whatsapp', slots: 2, status: 'active' }, { workspace_id: CLIENT, app_slug: 'linkedin', slots: 0, status: 'active' })
        vi.mocked(mocks.stripe.checkout.sessions.create).mockResolvedValue({ url: 'https://checkout.test/renew' } as never)

        await billing.createOrganizationRenewalCheckout(ctx(), 10, 'usd')

        expect(vi.mocked(mocks.stripe.checkout.sessions.create).mock.calls[0][0]).toMatchObject({
            line_items: [
                { price: PRICE, quantity: 10 },
                { price: 'price_whatsapp_slot', quantity: 2 },
            ],
        })
    })
})

describe('the free trial', () => {
    const TRIAL_END = Date.UTC(2026, 11, 19) / 1000
    const trialing = (overrides: Partial<Stripe.Subscription> & { quantity?: number } = {}) => subscription({ status: 'trialing', trial_end: TRIAL_END, ...overrides })

    it('holds one workspace while the trial runs, whatever it chose', async () => {
        await applied(trialing({ quantity: 12 }))
        expect(organization()).toMatchObject({ max_workspaces: 1, subscription_status: 'trialing', trial_ends_at: new Date(TRIAL_END * 1000).toISOString(), trial_converted_at: null })
    })

    // Stripe's first invoice after the trial: `open` for the hour before it charges the card.
    const firstInvoice = (status: 'open' | 'paid') => mocks.stripe.invoices.retrieve.mockResolvedValue({ id: 'in_1', status, billing_reason: 'subscription_cycle' })

    it('opens what it chose once the first invoice is paid, and dates it once', async () => {
        firstInvoice('paid')
        await applied(trialing({ quantity: 12 }))
        await applied(subscription({ quantity: 12, trial_end: TRIAL_END }))
        const convertedAt = organization().trial_converted_at
        expect(organization()).toMatchObject({ max_workspaces: 12, subscription_status: 'active', trial_converted_at: expect.any(String) })

        await applied(subscription({ quantity: 12, trial_end: TRIAL_END }))
        expect(organization().trial_converted_at).toBe(convertedAt)
    })

    it('keeps the one workspace of the trial while Stripe has not charged the card yet', async () => {
        firstInvoice('open')
        await applied(trialing({ quantity: 12 }))
        await applied(subscription({ quantity: 12, trial_end: TRIAL_END }))
        expect(organization()).toMatchObject({ max_workspaces: 1, subscription_status: 'active', trial_converted_at: null, status: 'active' })
    })

    it('never counts the $0 invoice that opened the trial as paid', async () => {
        mocks.stripe.invoices.retrieve.mockResolvedValue({ id: 'in_1', status: 'paid', billing_reason: 'subscription_create' })
        await applied(subscription({ quantity: 12, trial_end: TRIAL_END }))
        expect(organization()).toMatchObject({ max_workspaces: 1, trial_converted_at: null })
    })

    it('stops at once when the first invoice is refused, and comes back when it is paid', async () => {
        firstInvoice('open')
        await applied(trialing())
        await applied(subscription({ status: 'active', trial_end: TRIAL_END }))
        await applied(subscription({ status: 'past_due', trial_end: TRIAL_END }))
        expect(organization()).toMatchObject({ status: 'suspended', suspended_by: 'billing', ended_at: expect.any(String), trial_converted_at: null })

        firstInvoice('paid')
        await applied(subscription({ status: 'active', trial_end: TRIAL_END }))
        expect(organization()).toMatchObject({ status: 'active', ended_at: null, max_workspaces: 10, trial_converted_at: expect.any(String) })
    })

    it('waits for Stripe on a refused invoice of an organization that already paid', async () => {
        open(paidOrganization({ trial_ends_at: '2026-10-01T00:00:00.000Z', trial_converted_at: '2026-10-01T00:00:00.000Z' }))
        await applied(subscription({ status: 'past_due' }))
        expect(organization()).toMatchObject({ status: 'active', ended_at: null })
    })

    it('ends the trial when the agency pays now, on the workspaces it chose, behind the bank if need be', async () => {
        open(paidOrganization({ subscription_status: 'trialing', max_workspaces: 1, trial_ends_at: new Date(TRIAL_END * 1000).toISOString() }))
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(trialing({ quantity: 12 }))
        mocks.stripe.invoices.createPreview.mockResolvedValue({ amount_due: 21_600, total: 21_600 })

        expect(await billing.quoteOrganizationSeats(ctx(), 12)).toMatchObject({ seats: 12, endsTrial: true, dueNowCents: 21_600 })
        expect(mocks.stripe.invoices.createPreview).toHaveBeenCalledWith(expect.objectContaining({ subscription_details: { items: [{ id: 'si_1', quantity: 12 }], trial_end: 'now', proration_behavior: 'none' } }))

        mocks.updateWithPayment.mockResolvedValueOnce('pi_secret')
        expect(await billing.changeOrganizationSeats(ctx(), 12)).toEqual({ paymentClientSecret: 'pi_secret' })
        expect(mocks.updateWithPayment).toHaveBeenCalledExactlyOnceWith('sub_1', { items: [{ id: 'si_1', quantity: 12 }], trial_end: 'now', proration_behavior: 'none' })
        expect(organization().max_workspaces).toBe(1)
    })

    it('stays on trial when the card is declined, free to pay again', async () => {
        open(paidOrganization({ subscription_status: 'trialing', max_workspaces: 1, trial_ends_at: new Date(TRIAL_END * 1000).toISOString() }))
        mocks.stripe.subscriptions.retrieve.mockResolvedValueOnce(trialing({ quantity: 10 })).mockResolvedValue(trialing({ quantity: 10, pending_update: {} as Stripe.Subscription.PendingUpdate }))
        mocks.updateWithPayment.mockRejectedValueOnce(new Error('Your card was declined.'))
        await expect(billing.changeOrganizationSeats(ctx(), 12)).rejects.toMatchObject({ code: 'chargeRefused' })
        expect(mocks.stripe.subscriptions.update).toHaveBeenCalledExactlyOnceWith('sub_1', { items: [{ id: 'si_1', quantity: 10 }], proration_behavior: 'none' })
        expect(organization().max_workspaces).toBe(1)
    })

    it('shows the workspaces the trial will bill, not the one it holds', async () => {
        open(paidOrganization({ subscription_status: 'trialing', max_workspaces: 1, trial_ends_at: new Date(TRIAL_END * 1000).toISOString() }))
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(trialing({ quantity: 12 }))
        expect(await billing.loadOrganizationBilling(ctx())).toMatchObject({ status: 'trialing', seats: 12, trialEndsAt: new Date(TRIAL_END * 1000).toISOString(), monthlyCents: whiteLabelMonthlyCents(12) })
    })

    it('deletes a trial never paid 30 days after it ended', async () => {
        open(paidOrganization({ subscription_status: 'canceled', ended_at: '2026-12-01T00:00:00.000Z', trial_ends_at: '2026-12-01T00:00:00.000Z' }))
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription({ status: 'canceled' }))
        const view = await billing.loadOrganizationBilling(ctx())
        expect(view).toMatchObject({ mode: 'stripe', deletionAt: '2026-12-31T00:00:00.000Z' })
    })
})

describe('the day before a trial ends', () => {
    const NOW = new Date('2026-12-18T10:00:00.000Z')
    const trialOrganization = (overrides: Record<string, unknown> = {}) => paidOrganization({ subscription_status: 'trialing', max_workspaces: 1, trial_ends_at: '2026-12-19T09:00:00.000Z', ...overrides })

    beforeEach(() => {
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription({ status: 'trialing', quantity: 12 }))
        mocks.stripe.invoices.createPreview.mockResolvedValue({ total_excluding_tax: 17_760, subtotal: 17_760, currency: 'usd' })
    })

    it('tells the owners once what is charged and when', async () => {
        open(trialOrganization())
        expect(await notices.remindEndingOrganizationTrials(world.client as never, NOW)).toEqual({ reminded: [organization().id], failed: [] })
        expect(mocks.sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'trialEnding', workspaces: 12, amountLabel: '$177.60', organizationName: 'Nordlys' }))
        expect(mocks.stripe.invoices.createPreview).toHaveBeenCalledWith({ subscription: 'sub_1' })
        expect(organization().trial_reminder_sent_at).toBe(NOW.toISOString())

        await notices.remindEndingOrganizationTrials(world.client as never, NOW)
        expect(mocks.sendEmail).toHaveBeenCalledTimes(1)
    })

    it('says the first invoice as Stripe draws it, the Pro apps account of the trial included', async () => {
        open(trialOrganization())
        mocks.stripe.invoices.createPreview.mockResolvedValue({ total_excluding_tax: 19_760, subtotal: 19_760, currency: 'usd' })
        await notices.remindEndingOrganizationTrials(world.client as never, NOW)
        expect(mocks.sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'trialEnding', amountLabel: '$197.60' }))
    })

    it('tries again on the next sweep when Stripe could not be read', async () => {
        open(trialOrganization())
        mocks.stripe.subscriptions.retrieve.mockRejectedValueOnce(new Error('stripe down'))
        expect(await notices.remindEndingOrganizationTrials(world.client as never, NOW)).toEqual({ reminded: [], failed: [organization().id] })
        expect(organization().trial_reminder_sent_at ?? null).toBeNull()

        expect(await notices.remindEndingOrganizationTrials(world.client as never, NOW)).toEqual({ reminded: [organization().id], failed: [] })
        expect(mocks.sendEmail).toHaveBeenCalledTimes(1)
    })

    it.each([
        ['a trial further than a day', { trial_ends_at: '2026-12-20T09:00:00.000Z' }],
        ['a trial cancelled meanwhile', { cancel_at: '2026-12-19T09:00:00.000Z' }],
        ['an organization that pays', { subscription_status: 'active' }],
    ])('leaves alone %s', async (_case, overrides) => {
        open(trialOrganization(overrides))
        expect(await notices.remindEndingOrganizationTrials(world.client as never, NOW)).toEqual({ reminded: [], failed: [] })
        expect(mocks.sendEmail).not.toHaveBeenCalled()
    })
})

describe('the invoices', () => {
    const invoice = (attempt: number) => ({ id: 'in_9', attempt_count: attempt, amount_due: 15_000, currency: 'usd', hosted_invoice_url: 'https://pay.test/in_9', parent: { subscription_details: { subscription: 'sub_1' } } }) as unknown as Stripe.Invoice

    it('tells the owners of a declined payment on the first attempt only', async () => {
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription({ status: 'past_due' }))
        expect(await billing.recordOrganizationInvoice(invoice(1), 'failed')).toBe(true)
        expect(mocks.sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'paymentFailed', amountLabel: '$150', actionUrl: 'https://pay.test/in_9' }))
        await billing.recordOrganizationInvoice(invoice(2), 'failed')
        expect(mocks.sendEmail).toHaveBeenCalledTimes(1)
        expect(organization().subscription_status).toBe('past_due')
    })

    it('stays out of the way of a raise waiting on the bank', async () => {
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription({ pending_update: {} as Stripe.Subscription.PendingUpdate, latest_invoice: 'in_9' }))
        expect(await billing.recordOrganizationInvoice(invoice(1), 'failed')).toBe(true)
        expect(mocks.sendEmail).not.toHaveBeenCalled()
    })

    it('answers false for the invoice of a workspace plan', async () => {
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription({ metadata: {}, items: { data: [{ id: 'si', quantity: 1, price: { id: 'price_base' } }] } as unknown as Stripe.ApiList<Stripe.SubscriptionItem> }))
        expect(await billing.recordOrganizationInvoice(invoice(1), 'paid')).toBe(false)
    })
})

describe('changing how many workspaces it pays for', () => {
    beforeEach(() => mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription()))

    it('charges a raise at once, prorated, and writes it once paid', async () => {
        mocks.updateWithPayment.mockImplementationOnce(async () => (mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription({ quantity: 12 })), null))
        expect(await billing.changeOrganizationSeats(ctx(), 12)).toEqual({ paymentClientSecret: null })
        expect(mocks.updateWithPayment).toHaveBeenCalledExactlyOnceWith('sub_1', { items: [{ id: 'si_1', quantity: 12 }], proration_behavior: 'always_invoice' })
        expect(organization().max_workspaces).toBe(12)
    })

    it('hands the bank’s confirmation back to the browser and waits for it', async () => {
        mocks.updateWithPayment.mockResolvedValueOnce('pi_secret')
        expect(await billing.changeOrganizationSeats(ctx(), 20)).toEqual({ paymentClientSecret: 'pi_secret' })
        expect(organization().max_workspaces).toBe(10)
    })

    it('lowers from the next invoice, crediting nothing', async () => {
        await billing.changeOrganizationSeats(ctx(), 6)
        expect(mocks.stripe.subscriptions.update).toHaveBeenCalledExactlyOnceWith('sub_1', { items: [{ id: 'si_1', quantity: 6 }], proration_behavior: 'none' })
        expect(mocks.updateWithPayment).not.toHaveBeenCalled()
    })

    it.each([
        [4, 'organizationWorkspaceCount'],
        [101, 'organizationSeatsAboveMax'],
    ])('refuses %i workspaces', async (seats, code) => {
        await expect(billing.changeOrganizationSeats(ctx(), seats)).rejects.toMatchObject({ code })
    })

    it('changes and charges nothing for the count it already pays for', async () => {
        expect(await billing.changeOrganizationSeats(ctx(), 10)).toEqual({ paymentClientSecret: null })
        expect(mocks.stripe.subscriptions.update).not.toHaveBeenCalled()
        expect(mocks.updateWithPayment).not.toHaveBeenCalled()
    })

    it('refuses to go under the workspaces running, archived ones aside', async () => {
        open(paidOrganization(), [...[21, 22, 23, 24, 25, 26, 27].map(id => workspaceRow(id)), workspaceRow(28, { organization_archived_at: '2026-11-01T00:00:00Z' })])
        await expect(billing.changeOrganizationSeats(ctx(), 6)).rejects.toMatchObject({ code: 'organizationSeatsBelowActive', params: expect.objectContaining({ count: 7 }) })
        await expect(billing.changeOrganizationSeats(ctx(), 7)).resolves.toEqual({ paymentClientSecret: null })
    })

    it('waits for a raise the bank holds, or a card to settle', async () => {
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription({ status: 'past_due' }))
        await expect(billing.changeOrganizationSeats(ctx(), 12)).rejects.toMatchObject({ code: 'organizationSubscriptionNotActive' })
    })

    it('is for an organization billed on its own', async () => {
        open(organizationRow())
        await expect(billing.changeOrganizationSeats(ctx(), 12)).rejects.toMatchObject({ code: 'organizationBillingManual' })
    })

    it('quotes a raise with what Stripe charges now, and a cut with the next month', async () => {
        mocks.stripe.invoices.createPreview.mockResolvedValue({ amount_due: 2_345, total: 2_345 })
        expect(await billing.quoteOrganizationSeats(ctx(), 12)).toMatchObject({ direction: 'up', dueNowCents: 2_345, nextMonthlyCents: 12 * 1880 })
        expect(await billing.quoteOrganizationSeats(ctx(), 5)).toMatchObject({ direction: 'down', dueNowCents: 0, nextMonthlyCents: 10_000 })
    })
})

describe('changing the currency of its invoices', () => {
    const inEuros = (overrides: Parameters<typeof subscription>[0] = {}) => subscription({ id: 'sub_2', currency: 'eur', ...overrides })

    it('moves to the subscription in euros, its workspaces untouched', async () => {
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription())
        mocks.replaceInCurrency.mockResolvedValueOnce({ subscription: inEuros(), switched: true })
        await billing.changeOrganizationCurrency(ctx(), 'eur')
        expect(mocks.replaceInCurrency).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'sub_1' }), 'eur')
        expect(organization()).toMatchObject({ stripe_subscription_id: 'sub_2', billing_currency: 'eur', max_workspaces: 10, status: 'active' })
        expect(mocks.archive).not.toHaveBeenCalled()
    })

    it('waits for a lower count already scheduled, and for whatever holds the currency', async () => {
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription())
        open(paidOrganization({ scheduled_seats: 6 }))
        await expect(billing.changeOrganizationCurrency(ctx(), 'eur')).rejects.toMatchObject({ code: 'currencyLocked' })
        open()
        mocks.currencyLock.mockResolvedValueOnce('discount')
        await expect(billing.changeOrganizationCurrency(ctx(), 'eur')).rejects.toMatchObject({ code: 'currencyLocked' })
        expect(mocks.replaceInCurrency).not.toHaveBeenCalled()
    })

    it('says the change failed when it runs on in dollars', async () => {
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription())
        mocks.replaceInCurrency.mockResolvedValueOnce({ subscription: subscription({ id: 'sub_2' }), switched: false })
        await expect(billing.changeOrganizationCurrency(ctx(), 'eur')).rejects.toMatchObject({ code: 'currencyChangeFailed' })
        expect(organization()).toMatchObject({ stripe_subscription_id: 'sub_2', billing_currency: 'usd' })
    })

    it('is not suspended by the end of the subscription that made way', async () => {
        open(paidOrganization({ stripe_subscription_id: 'sub_2', billing_currency: 'eur' }))
        await billing.endOrganizationSubscription(subscription({ status: 'canceled', metadata: { kind: 'organization_subscription', replaced_for_currency: 'eur' } }))
        expect(organization()).toMatchObject({ status: 'active', subscription_status: 'active' })
        expect(mocks.archive).not.toHaveBeenCalled()
    })

    it('counts its workspaces on the grid in euros, though Stripe shows the price in dollars', async () => {
        open(paidOrganization({ stripe_subscription_id: 'sub_2', billing_currency: 'eur' }))
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(inEuros())
        mocks.stripe.prices.retrieve.mockResolvedValue({ id: PRICE, currency: 'usd', billing_scheme: 'tiered', tiers: whiteLabelStripeTiers(), currency_options: { eur: { tiers: whiteLabelStripeTiers('eur') } } })
        expect(await billing.loadOrganizationBilling(ctx())).toMatchObject({ currency: 'eur', monthlyCents: whiteLabelMonthlyCents(10, 'eur') })
    })
})

describe('an organization billed on the workspaces it runs', () => {
    const waiting = (...items: [amount: number, subscription: string][]) => ({
        async *[Symbol.asyncIterator]() {
            for (const [amount, id] of items) yield { amount, parent: { subscription_details: { subscription: id } } }
        },
    })
    const prorated = (overrides: Record<string, unknown> = {}) => paidOrganization({ prorated_seats: true, max_workspaces: 300, ...overrides })

    it('counts its price on what Stripe bills, apart from its ceiling, with the changes that wait', async () => {
        open(prorated())
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription({ quantity: 12 }))
        mocks.stripe.invoiceItems.list.mockReturnValue(waiting([-5_000, 'sub_1'], [8_500, 'sub_1'], [900, 'sub_other']))
        expect(await billing.loadOrganizationBilling(ctx())).toMatchObject({ prorated: true, seats: 300, billedSeats: 12, monthlyCents: whiteLabelMonthlyCents(12, 'usd'), pendingCents: 3_500, autoTopUp: null, currencyLock: 'prorated' })
    })

    it('says it does not know the changes that wait when Stripe does not answer', async () => {
        open(prorated())
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription())
        mocks.stripe.invoiceItems.list.mockImplementation(() => {
            throw new Error('stripe down')
        })
        expect(await billing.loadOrganizationBilling(ctx())).toMatchObject({ billedSeats: 10, pendingCents: null })
    })

    it('reads nothing more for the others', async () => {
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription())
        expect(await billing.loadOrganizationBilling(ctx())).toMatchObject({ prorated: false, seats: 10, billedSeats: 10, pendingCents: 0, autoTopUp: { enabled: false } })
        expect(mocks.stripe.invoiceItems.list).not.toHaveBeenCalled()
    })

    it('keeps its ceiling when a webhook brings another quantity', async () => {
        open(prorated())
        await applied(subscription({ quantity: 14, status: 'past_due' }))
        expect(organization()).toMatchObject({ max_workspaces: 300, scheduled_seats: null, subscription_status: 'past_due' })
    })

    it('keeps its currency', async () => {
        open(prorated())
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription())
        await expect(billing.changeOrganizationCurrency(ctx(), 'eur')).rejects.toMatchObject({ code: 'currencyLocked' })
        expect(mocks.replaceInCurrency).not.toHaveBeenCalled()
    })

    it('can come back with more workspaces than are sold alone', async () => {
        open(prorated({ ended_at: '2026-12-01T00:00:00.000Z', subscription_status: 'canceled' }), Array.from({ length: 120 }, (_, index) => workspaceRow(CLIENT + index)))
        mocks.stripe.checkout.sessions.create.mockResolvedValue({ url: 'https://checkout.test/renew' })
        await billing.createOrganizationRenewalCheckout(ctx(), 100, 'usd')
        expect(mocks.stripe.checkout.sessions.create).toHaveBeenCalledOnce()
    })
})

describe('the console’s Billing', () => {
    it('says an organization billed by hand is', async () => {
        open(organizationRow())
        expect(await billing.loadOrganizationBilling(ctx())).toEqual({ mode: 'manual' })
    })

    it('counts the price of every workspace at the total, and when an ended one is deleted', async () => {
        open(paidOrganization({ ended_at: '2026-12-01T00:00:00.000Z', subscription_status: 'canceled' }))
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription({ status: 'canceled' }))
        expect(await billing.loadOrganizationBilling(ctx())).toMatchObject({ mode: 'stripe', status: 'ended', seats: 10, activeWorkspaces: 1, workspaceCents: 1900, monthlyCents: 19_000, deletionAt: '2027-03-01T00:00:00.000Z', heldByRerun: false })
    })

    it('says no amount rather than the formula when Stripe does not tell its price', async () => {
        mocks.stripe.subscriptions.retrieve.mockRejectedValue(new Error('stripe down'))
        expect(await billing.loadOrganizationBilling(ctx())).toMatchObject({ seats: 10, priceTiers: null, workspaceCents: null, monthlyCents: null })
    })

    it('counts an agency that kept an older price on the tiers of that price', async () => {
        const older = { id: 'price_older', currency: 'usd', billing_scheme: 'tiered', tiers: [{ up_to: 9, unit_amount: 2000 }, { up_to: 'inf', unit_amount: 1500 }] }
        const onOlderPrice = subscription({ items: { data: [{ id: 'si_1', quantity: 10, price: older, current_period_end: PERIOD_END }] } as unknown as Stripe.ApiList<Stripe.SubscriptionItem> })
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(onOlderPrice)
        mocks.stripe.invoices.createPreview.mockResolvedValue({ amount_due: 3_000, total: 3_000 })
        expect(await billing.loadOrganizationBilling(ctx())).toMatchObject({ seats: 10, workspaceCents: 1500, monthlyCents: 15_000, priceTiers: [{ up_to: 9, unit_amount: 2000 }, { up_to: 'inf', unit_amount: 1500 }] })
        expect(await billing.quoteOrganizationSeats(ctx(), 12)).toMatchObject({ nextMonthlyCents: 12 * 1500 })
    })

    it('puts the deletion 14 days after a notice that came late', async () => {
        open(paidOrganization({ status: 'suspended', suspended_by: 'billing', ended_at: '2026-12-01T00:00:00.000Z', deletion_notice_at: '2027-03-05T00:00:00.000Z', subscription_status: 'canceled' }))
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription({ status: 'canceled' }))
        expect(await billing.loadOrganizationBilling(ctx())).toMatchObject({ deletionAt: '2027-03-19T00:00:00.000Z', heldByRerun: false })
    })

    it('says when Rerun is who suspended it', async () => {
        open(paidOrganization({ status: 'suspended', suspended_by: 'rerun', ended_at: '2026-12-01T00:00:00.000Z', subscription_status: 'canceled' }))
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription({ status: 'canceled' }))
        expect(await billing.loadOrganizationBilling(ctx())).toMatchObject({ status: 'ended', heldByRerun: true })
    })
})
