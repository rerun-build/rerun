import { whiteLabelStripeTiers } from '@rerun/contracts'
import Stripe from 'stripe'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CLIENT, NORDLYS, organizationContext, organizationRow, organizationWorld, workspaceRow, type OrganizationWorld } from '@/ee/test/organization-world'
import type { FakeStripe } from '@/ee/test/stripe-fake'
import { withServiceRole } from '@/test/service-role'

const mocks = vi.hoisted(() => ({
    stripe: null as unknown as FakeStripe,
    updateWithPayment: vi.fn(),
    sendEmail: vi.fn(async (_email: { kind: string }) => ({ ok: true, id: 'email' })),
}))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/session/getServerSession', () => ({ getSessionIdentity: vi.fn() }))
vi.mock('@/ee/lib/billing/stripe', async importOriginal => ({
    ...(await importOriginal<object>()),
    get stripe() {
        return mocks.stripe
    },
}))
vi.mock('@/ee/services/billing', () => ({ updateWithPayment: mocks.updateWithPayment, savedCard: () => null }))
vi.mock('@/app/api/_services/email.service', () => ({ sendOrganizationBillingEmail: mocks.sendEmail }))
vi.mock('@/lib/email/recipient', async () => {
    const { EMAILS } = await import('@/ee/test/organization-world')
    return { loadEmailRecipient: async (_supabase: unknown, userId: string) => (EMAILS[userId] ? { email: EMAILS[userId] } : null) }
})
vi.mock('@/lib/i18n/recipient-locale', () => ({ recipientLocale: async () => 'en' }))
vi.mock('next/server', () => ({ after: (task: () => unknown) => void task() }))
vi.mock('@rerun/cloud/organizations', () => ({ ORGANIZATIONS_ENABLED: true }))

const seats = await import('./organization-seats.service')
const topUps = await import('./organization-auto-top-up.service')
const { fakeStripe } = await import('@/ee/test/stripe-fake')

const PRICE = 'price_white_label'
const PERIOD_END = Date.UTC(2027, 0, 1) / 1000
const NEXT_PERIOD_END = Date.UTC(2027, 1, 1) / 1000
const isoOf = (seconds: number) => new Date(seconds * 1000).toISOString()

let world: OrganizationWorld
// The subscription as Stripe holds it: an update changes it, so a second read sees the first change.
let live: { quantity: number; status: string; periodEnd: number; metadata: Record<string, string>; pendingUpdate: object | null }
let charges: number[]

function subscription(): Stripe.Subscription {
    return {
        id: 'sub_1',
        object: 'subscription',
        customer: 'cus_1',
        currency: 'usd',
        status: live.status,
        metadata: { kind: 'organization_subscription', ...live.metadata },
        cancel_at: null,
        cancel_at_period_end: false,
        pending_update: live.pendingUpdate,
        latest_invoice: { id: 'in_1', amount_paid: charges.at(-1) ?? 0 },
        items: { data: [{ id: 'si_1', quantity: live.quantity, price: { id: PRICE, currency: 'usd', billing_scheme: 'tiered', tiers: whiteLabelStripeTiers() }, current_period_end: live.periodEnd }] },
    } as unknown as Stripe.Subscription
}

type Update = { items: { quantity: number }[]; proration_behavior: string; metadata?: Record<string, string> }

function write({ items, proration_behavior, metadata }: Update) {
    if (proration_behavior === 'always_invoice') charges.push((items[0]!.quantity - live.quantity) * 1000)
    live.quantity = items[0]!.quantity
    live.pendingUpdate = null
    for (const [key, value] of Object.entries(metadata ?? {})) {
        if (value === '') delete live.metadata[key]
        else live.metadata[key] = value
    }
}

const declined = (code = 'card_declined') => new Stripe.errors.StripeCardError({ type: 'card_error', code, message: 'declined' } as never)
const refuseCharges = (error: Error) =>
    mocks.stripe.subscriptions.update.mockImplementation(async (_id: string, params: Update) => {
        if (params.proration_behavior === 'always_invoice') throw error
        write(params)
        return subscription()
    })

const RULE = { auto_top_up_enabled: true, auto_top_up_threshold: 2, auto_top_up_batch: 5, auto_top_up_max: 20 }

function open({ row = {}, running = 1 }: { row?: Record<string, unknown>; running?: number } = {}) {
    world = organizationWorld({
        organizations: [organizationRow({ billing: 'stripe', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', subscription_status: 'active', max_workspaces: 10, current_period_end: isoOf(PERIOD_END), ...row })],
        workspaces: Array.from({ length: running }, (_, index) => workspaceRow(CLIENT + index)),
    })
    withServiceRole(world)
}

const organization = () => world.rows('organizations')[0]!
const db = () => organizationContext(world).supabase
const set = (count: number, paidBy: 'browser' | 'offSession' = 'offSession') => seats.setPaidSeats(db(), NORDLYS, count, paidBy)
const inStep = async () => seats.writeSubscription(db(), await seats.readBillingRow(db(), NORDLYS), subscription())
const emails = () => mocks.sendEmail.mock.calls.map(([email]) => email.kind)

beforeEach(() => {
    vi.clearAllMocks()
    process.env.STRIPE_PRICE_WHITE_LABEL_MONTHLY = PRICE
    mocks.stripe = fakeStripe()
    live = { quantity: 10, status: 'active', periodEnd: PERIOD_END, metadata: {}, pendingUpdate: null }
    charges = []
    mocks.stripe.subscriptions.retrieve.mockImplementation(async () => subscription())
    mocks.stripe.subscriptions.update.mockImplementation(async (_id: string, params: Update) => (write(params), subscription()))
    mocks.updateWithPayment.mockImplementation(async (_id: string, params: Update) => (write(params), null))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    open()
})

describe('a lower count', () => {
    it('waits for the end of the month paid, and says what is coming', async () => {
        await set(6)
        expect(live.quantity).toBe(6)
        expect(charges).toEqual([])
        expect(organization()).toMatchObject({ max_workspaces: 10, scheduled_seats: 6 })

        await inStep()
        expect(organization()).toMatchObject({ max_workspaces: 10, scheduled_seats: 6 })

        live.periodEnd = NEXT_PERIOD_END
        await inStep()
        expect(organization()).toMatchObject({ max_workspaces: 6, scheduled_seats: null, current_period_end: isoOf(NEXT_PERIOD_END) })
    })

    it('is dropped by the count paid for today, and by Keep, charging nothing', async () => {
        await set(6)
        await set(10)
        expect(organization()).toMatchObject({ max_workspaces: 10, scheduled_seats: null })
        await set(7)
        await seats.keepPaidSeats(db(), NORDLYS)
        expect(organization()).toMatchObject({ max_workspaces: 10, scheduled_seats: null })
        expect(live.quantity).toBe(10)
        expect(charges).toEqual([])
    })

    it('follows the workspaces opened since it was asked for', async () => {
        await set(6)
        world.rows('workspaces').push(...Array.from({ length: 7 }, (_, index) => workspaceRow(50 + index)))
        await seats.fitScheduledCut(db(), NORDLYS)
        expect(organization()).toMatchObject({ max_workspaces: 10, scheduled_seats: 8 })
    })
})

describe('a raise while a lower count is scheduled', () => {
    beforeEach(() => set(6))

    it('charges only what is above the places already paid, and drops the lower count', async () => {
        await expect(set(12)).resolves.toMatchObject({ chargedCents: 2_000 })
        expect(charges).toEqual([2_000])
        expect(organization()).toMatchObject({ max_workspaces: 12, scheduled_seats: null })
        expect(live.metadata).toEqual({})
    })

    it('quotes the same, whatever Stripe already carries', async () => {
        mocks.stripe.invoices.createPreview.mockImplementation(async ({ subscription_details }: { subscription_details: { items: { quantity: number }[] } }) => ({ total: subscription_details.items[0]!.quantity * 100, starting_balance: 0 }))
        await expect(seats.quoteSeats(db(), NORDLYS, 12, { trial: 'refuse' })).resolves.toMatchObject({ direction: 'up', dueNowCents: 200 })
    })

    it('puts the lower count back when the card is refused', async () => {
        refuseCharges(declined())
        await expect(set(12)).rejects.toMatchObject({ code: 'chargeRefused' })
        expect(live).toMatchObject({ quantity: 6, metadata: {} })
        await inStep()
        expect(organization()).toMatchObject({ max_workspaces: 10, scheduled_seats: 6 })
    })

    it('puts it back when nobody confirmed with the bank', async () => {
        mocks.updateWithPayment.mockImplementation(async () => {
            live.pendingUpdate = {}
            return 'pi_secret'
        })
        await expect(set(12, 'browser')).resolves.toMatchObject({ paymentClientSecret: 'pi_secret' })
        await seats.restoreScheduledCut(subscription())
        expect(live.quantity).toBe(10)

        live.pendingUpdate = null
        await seats.restoreScheduledCut(subscription())
        expect(live).toMatchObject({ quantity: 6, metadata: {} })
        expect(organization()).toMatchObject({ max_workspaces: 10, scheduled_seats: 6 })
    })
})

describe('a raise the bank did not confirm', () => {
    const holdRaise = () =>
        mocks.updateWithPayment.mockImplementation(async () => {
            live.pendingUpdate = {}
            return 'pi_secret'
        })

    it('is dropped at once, so the next try goes through', async () => {
        holdRaise()
        await set(12, 'browser')
        await expect(set(12)).rejects.toMatchObject({ code: 'organizationSubscriptionNotActive' })
        await seats.abandonHeldRaise(db(), NORDLYS)
        expect(live).toMatchObject({ quantity: 10, pendingUpdate: null })
        await set(12)
        expect(organization()).toMatchObject({ max_workspaces: 12 })
    })

    it('gives the lower count back', async () => {
        await set(6)
        holdRaise()
        await set(12, 'browser')
        await seats.abandonHeldRaise(db(), NORDLYS)
        expect(live).toMatchObject({ quantity: 6, metadata: {}, pendingUpdate: null })
        expect(organization()).toMatchObject({ max_workspaces: 10, scheduled_seats: 6 })
    })

    it('undoes nothing once it is paid', async () => {
        await set(12)
        await seats.abandonHeldRaise(db(), NORDLYS)
        expect(live.quantity).toBe(12)
        expect(charges).toEqual([2_000])
    })
})

describe('a card declined in the console', () => {
    beforeEach(() => {
        mocks.updateWithPayment.mockImplementation(async () => {
            live.pendingUpdate = {}
            throw new Error('Your card was declined.')
        })
    })

    it('says so, and leaves nothing at Stripe that would refuse the next try', async () => {
        await expect(set(12, 'browser')).rejects.toMatchObject({ code: 'chargeRefused' })
        expect(live).toMatchObject({ quantity: 10, pendingUpdate: null })
        expect(organization()).toMatchObject({ max_workspaces: 10, scheduled_seats: null })

        mocks.updateWithPayment.mockImplementation(async (_id: string, params: Update) => (write(params), null))
        await set(12, 'browser')
        expect(organization()).toMatchObject({ max_workspaces: 12 })
    })

    it('puts the lower count back', async () => {
        await set(6)
        await expect(set(12, 'browser')).rejects.toMatchObject({ code: 'chargeRefused' })
        expect(live).toMatchObject({ quantity: 6, metadata: {}, pendingUpdate: null })
    })

    it('keeps the error of anything else', async () => {
        mocks.updateWithPayment.mockRejectedValue(new Error('stripe down'))
        await expect(set(12, 'browser')).rejects.toThrow('stripe down')
        expect(live.quantity).toBe(10)
    })
})

describe('setting the count', () => {
    it('charges once however often the same total is asked for, even at the same time', async () => {
        await Promise.all([set(15), set(15), set(15)])
        await set(15)
        expect(charges).toEqual([5_000])
        expect(organization()).toMatchObject({ max_workspaces: 15 })
    })

    it('takes over a lock a dead process left, and frees its own', async () => {
        open({ row: { seats_locked_until: new Date(Date.now() - 1000).toISOString() } })
        await set(12)
        expect(Date.parse(String(organization().seats_locked_until))).toBe(0)
    })

    it('says a bank confirmation apart from a refused card', async () => {
        refuseCharges(declined('subscription_payment_intent_requires_action'))
        await expect(set(12)).rejects.toMatchObject({ code: 'organizationSeatsConfirm' })
        expect(organization()).toMatchObject({ max_workspaces: 10 })
    })

    it('refuses during the free trial, and past the maximum', async () => {
        await expect(set(101)).rejects.toMatchObject({ code: 'organizationSeatsAboveMax' })
        live.status = 'trialing'
        await expect(set(12)).rejects.toMatchObject({ code: 'organizationTrialRunning' })
        await expect(seats.quoteSeats(db(), NORDLYS, 12, { trial: 'refuse' })).rejects.toMatchObject({ code: 'organizationTrialRunning' })
        expect(charges).toEqual([])
    })
})

describe('between the end of the trial and its first payment', () => {
    it('sells nothing, though Stripe already calls the subscription active', async () => {
        open({ row: { max_workspaces: 1, trial_ends_at: '2026-12-30T00:00:00.000Z' } })
        const refused = { code: 'organizationSubscriptionNotActive' }
        await expect(set(12)).rejects.toMatchObject(refused)
        await expect(seats.quoteSeats(db(), NORDLYS, 12, { trial: 'quote' })).rejects.toMatchObject(refused)
        await expect(topUps.saveAutoTopUp(db(), NORDLYS, { enabled: true, threshold: 2, batch: 5, max: 20 })).rejects.toMatchObject(refused)
        expect(charges).toEqual([])
    })
})

describe('the auto top-up', () => {
    const settle = async () => {
        topUps.settlePlacesLater(db(), NORDLYS)
        await vi.waitFor(() => expect(Date.parse(String(organization().seats_locked_until))).toBe(0))
        await new Promise(resolve => setTimeout(resolve, 20))
    }

    it('buys one batch when no more than the threshold are left, and tells the owners', async () => {
        open({ row: RULE, running: 7 })
        await settle()
        expect(charges).toEqual([])

        world.rows('workspaces').push(workspaceRow(60))
        await settle()
        expect(charges).toEqual([5_000])
        expect(organization()).toMatchObject({ max_workspaces: 15 })
        expect(mocks.sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'topUpBought', workspaces: 15, addedWorkspaces: 5, amountLabel: '$50' }))
    })

    it('makes the room ten creations at once need with one purchase', async () => {
        open({ row: { ...RULE, auto_top_up_batch: 10, auto_top_up_max: 40 }, running: 10 })
        await Promise.all(Array.from({ length: 10 }, () => topUps.assertRoomForWorkspace(db(), NORDLYS)))
        expect(charges).toEqual([10_000])
        expect(organization()).toMatchObject({ max_workspaces: 20 })
    })

    it('stops at its ceiling with a smaller last batch, then says so once', async () => {
        open({ row: { ...RULE, auto_top_up_max: 12 }, running: 10 })
        await topUps.assertRoomForWorkspace(db(), NORDLYS)
        expect(organization()).toMatchObject({ max_workspaces: 12 })

        world.rows('workspaces').push(workspaceRow(60), workspaceRow(61))
        await expect(topUps.assertRoomForWorkspace(db(), NORDLYS)).rejects.toMatchObject({ code: 'organizationWorkspaceLimit', params: { max: 12 } })
        await expect(topUps.assertRoomForWorkspace(db(), NORDLYS)).rejects.toMatchObject({ code: 'organizationWorkspaceLimit' })
        expect(charges).toEqual([2_000])
        expect(emails()).toEqual(['topUpBought', 'topUpLimit'])
    })

    it('pauses on a refused card, tells the owners once and waits for one of them', async () => {
        open({ row: RULE, running: 10 })
        refuseCharges(declined())
        await expect(topUps.assertRoomForWorkspace(db(), NORDLYS)).rejects.toMatchObject({ code: 'organizationWorkspaceLimit' })
        await expect(topUps.assertRoomForWorkspace(db(), NORDLYS)).rejects.toMatchObject({ code: 'organizationWorkspaceLimit' })
        expect(organization()).toMatchObject({ max_workspaces: 10, auto_top_up_paused_at: expect.any(String) })
        expect(mocks.stripe.subscriptions.update).toHaveBeenCalledTimes(1)
        expect(emails()).toEqual(['topUpRefused'])
    })

    it.each([
        ['off', { auto_top_up_enabled: false }],
        ['on a payment to settle', { subscription_status: 'past_due' }],
        ['on its free trial', { subscription_status: 'trialing', trial_ends_at: '2027-01-01T00:00:00.000Z' }],
        ['about to leave', { cancel_at: '2027-01-01T00:00:00.000Z' }],
        ['billed by hand', { billing: 'manual' }],
    ])('buys nothing for an organization %s', async (_case, row) => {
        open({ row: { ...RULE, ...row }, running: 10 })
        await expect(topUps.assertRoomForWorkspace(db(), NORDLYS)).rejects.toMatchObject({ code: 'organizationWorkspaceLimit' })
        expect(mocks.stripe.subscriptions.update).not.toHaveBeenCalled()
    })
})

describe('saving the auto top-up', () => {
    const rule = { enabled: true, threshold: 2, batch: 5, max: 20 }

    it('only writes the rule while enough places are left', async () => {
        await expect(topUps.saveAutoTopUp(db(), NORDLYS, rule)).resolves.toBe(0)
        expect(organization()).toMatchObject({ ...RULE, auto_top_up_paused_at: null })
        expect(charges).toEqual([])
        expect(emails()).toEqual([])
    })

    it('buys the first batch at once when too few are left, and tells the owners', async () => {
        open({ running: 9 })
        await expect(topUps.saveAutoTopUp(db(), NORDLYS, rule)).resolves.toBe(5_000)
        expect(organization()).toMatchObject({ max_workspaces: 15, auto_top_up_enabled: true })
        expect(mocks.sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'topUpBought', workspaces: 15, addedWorkspaces: 5, amountLabel: '$50' }))
    })

    it('answers what it charged even when the email does not leave', async () => {
        open({ running: 9 })
        mocks.sendEmail.mockRejectedValueOnce(new Error('down'))
        await expect(topUps.saveAutoTopUp(db(), NORDLYS, rule)).resolves.toBe(5_000)
        expect(organization()).toMatchObject({ max_workspaces: 15, auto_top_up_enabled: true })
    })

    it('keeps the rule as it was when the card is refused', async () => {
        open({ row: { ...RULE, auto_top_up_paused_at: '2026-12-20T00:00:00.000Z' }, running: 9 })
        refuseCharges(declined())
        await expect(topUps.saveAutoTopUp(db(), NORDLYS, { ...rule, max: 30 })).rejects.toMatchObject({ code: 'chargeRefused' })
        expect(organization()).toMatchObject({ auto_top_up_max: 20, auto_top_up_paused_at: '2026-12-20T00:00:00.000Z' })
    })

    it('waits for the first payment, and turns off without asking Stripe, keeping what was sent', async () => {
        live.status = 'trialing'
        await expect(topUps.saveAutoTopUp(db(), NORDLYS, rule)).rejects.toMatchObject({ code: 'organizationTrialRunning' })
        mocks.stripe.subscriptions.retrieve.mockClear()
        await topUps.saveAutoTopUp(db(), NORDLYS, { ...rule, enabled: false, max: 40 })
        expect(organization()).toMatchObject({ auto_top_up_enabled: false, auto_top_up_max: 40 })
        expect(mocks.stripe.subscriptions.retrieve).not.toHaveBeenCalled()
    })
})

describe('an organization whose quantity follows its workspaces', () => {
    beforeEach(() => open({ row: { prorated_seats: true, max_workspaces: 300 }, running: 10 }))

    it('keeps its ceiling whatever the subscription says', async () => {
        live.quantity = 5
        await inStep()
        live.periodEnd = NEXT_PERIOD_END
        await inStep()
        expect(organization()).toMatchObject({ max_workspaces: 300, scheduled_seats: null, current_period_end: isoOf(NEXT_PERIOD_END) })
    })

    it('keeps the ceiling set since the row was read, and the rest of what the subscription says', async () => {
        open({ running: 10 })
        const before = await seats.readBillingRow(db(), NORDLYS)
        Object.assign(organization(), { prorated_seats: true, max_workspaces: 300 })
        Object.assign(live, { quantity: 7, status: 'past_due', periodEnd: NEXT_PERIOD_END })
        await seats.writeSubscription(db(), before, subscription())
        expect(organization()).toMatchObject({ max_workspaces: 300, scheduled_seats: null, subscription_status: 'past_due', current_period_end: isoOf(NEXT_PERIOD_END) })
    })

    it('follows the subscription again when it stopped since the row was read', async () => {
        const before = await seats.readBillingRow(db(), NORDLYS)
        Object.assign(organization(), { prorated_seats: false, max_workspaces: 10 })
        live.quantity = 12
        await seats.writeSubscription(db(), before, subscription())
        expect(organization()).toMatchObject({ prorated_seats: false, max_workspaces: 12 })
    })

    it('has no place to price, buy, give up or keep', async () => {
        await expect(seats.quoteSeats(db(), NORDLYS, 12, { trial: 'refuse' })).rejects.toMatchObject({ code: 'organizationBillingManual' })
        await expect(set(12)).rejects.toMatchObject({ code: 'organizationBillingManual' })
        await expect(seats.keepPaidSeats(db(), NORDLYS)).rejects.toMatchObject({ code: 'organizationBillingManual' })
        expect(live.quantity).toBe(10)
        expect(charges).toEqual([])
    })

    it('opens up to its ceiling without charging, even with an old rule to buy more', async () => {
        open({ row: { ...RULE, prorated_seats: true, max_workspaces: 11 }, running: 10 })
        await topUps.assertRoomForWorkspace(db(), NORDLYS)
        world.rows('workspaces').push(workspaceRow(60))
        await expect(topUps.assertRoomForWorkspace(db(), NORDLYS)).rejects.toMatchObject({ code: 'organizationWorkspaceLimit', params: { max: 11 } })
        expect(charges).toEqual([])
    })

    it('opens nothing more while a payment is due', async () => {
        open({ row: { prorated_seats: true, max_workspaces: 300, subscription_status: 'past_due' }, running: 10 })
        await expect(topUps.assertRoomForWorkspace(db(), NORDLYS)).rejects.toMatchObject({ code: 'organizationSubscriptionNotActive' })
    })

    it('takes no auto top-up', async () => {
        await expect(topUps.saveAutoTopUp(db(), NORDLYS, { enabled: true, threshold: 2, batch: 5, max: 20 })).rejects.toMatchObject({ code: 'organizationBillingManual' })
        await expect(topUps.saveAutoTopUp(db(), NORDLYS, { enabled: false, threshold: 2, batch: 5, max: 20 })).rejects.toMatchObject({ code: 'organizationBillingManual' })
        expect(organization().auto_top_up_enabled).toBeFalsy()
    })
})

it('still opens workspaces on places paid ahead while a payment is late', async () => {
    open({ row: { subscription_status: 'past_due' }, running: 9 })
    await expect(topUps.assertRoomForWorkspace(db(), NORDLYS)).resolves.toBeUndefined()
})
