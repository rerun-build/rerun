import type { OrganizationPayment } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { stripe } from '@/ee/lib/billing/stripe'
import { ADMIN, HAVRE, NORDLYS, organizationContext, organizationRow, organizationWorld, OWNER, type OrganizationWorld } from '@/ee/test/organization-world'
import { withServiceRole } from '@/test/service-role'

const session = vi.hoisted(() => ({ identity: vi.fn() }))
vi.mock('@/ee/lib/billing/stripe', async importOriginal => ({ ...(await importOriginal<typeof import('@/ee/lib/billing/stripe')>()), stripe: (await import('@/ee/test/stripe-fake')).fakeStripe() }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/session/getServerSession', () => ({ getSessionIdentity: session.identity }))
vi.mock('@/lib/brand/server', () => ({ getBrand: async () => ({ organizationId: null }) }))
vi.mock('@rerun/cloud/organizations', () => ({ ORGANIZATIONS_ENABLED: true }))

const { listOrganizationPayments, readOrganizationPayments } = await import('./organization-payments.service')

const day = (month: number, date: number) => Date.UTC(2026, month - 1, date) / 1000
const isoDay = (month: number, date: number) => new Date(day(month, date) * 1000).toISOString()

type Fields = Record<string, unknown>

const line = (price: string, quantity: number, amount: number, extra: Fields = {}) => ({
    description: `${quantity} × ${price}`,
    quantity,
    amount,
    period: { start: day(10, 1), end: day(11, 1) },
    pricing: { price_details: { price } },
    parent: { subscription_item_details: { proration: false } },
    ...extra,
})
const prorated = (price: string, quantity: number, amount: number) => line(price, quantity, amount, { parent: { subscription_item_details: { proration: true } } })

type InvoiceFields = Fields & { subscription?: string | null; metadata?: Fields; intent?: string | null }

function invoice(id: string, created: number, { subscription = 'sub_1', metadata = {}, intent = `pi_${id}`, ...fields }: InvoiceFields = {}) {
    const total = (fields.total as number | undefined) ?? 20_000
    return {
        id,
        created,
        currency: 'usd',
        status: 'paid',
        billing_reason: 'subscription_cycle',
        total,
        amount_paid: total,
        amount_remaining: 0,
        attempted: true,
        next_payment_attempt: null,
        description: null,
        metadata: {},
        status_transitions: { paid_at: created },
        invoice_pdf: `https://pdf.test/${id}`,
        hosted_invoice_url: `https://pay.test/${id}`,
        parent: subscription ? { subscription_details: { subscription, metadata } } : null,
        lines: { data: [line('price_white_label', 10, total)], has_more: false },
        payments: { data: intent ? [{ payment: { type: 'payment_intent', payment_intent: intent } }] : [] },
        ...fields,
    }
}

function charge(id: string, created: number, amount: number, fields: Fields = {}) {
    return {
        id,
        created,
        currency: 'usd',
        status: 'succeeded',
        amount,
        amount_captured: amount,
        description: null,
        payment_intent: `pi_${id}`,
        metadata: {},
        payment_method_details: { card: { brand: 'visa', last4: '4242' } },
        receipt_url: `https://receipt.test/${id}`,
        refunds: { data: [], has_more: false },
        ...fields,
    }
}

const refund = (id: string, created: number, amount: number, status = 'succeeded') => ({ id, created, amount, currency: 'usd', status })
const creditsBought = { kind: 'organization_credit_purchase', organization_id: NORDLYS, dollars: '250' }

// Stripe's lists, as the SDK pages through them on its own.
const listOf = (items: unknown[]) => ({ data: items, async *[Symbol.asyncIterator]() { yield* items } }) as never

let world: OrganizationWorld

function stripeHas({ invoices = [], charges = [], creditNotes = [] }: { invoices?: unknown[]; charges?: unknown[]; creditNotes?: unknown[] }) {
    vi.mocked(stripe.invoices.list).mockReturnValue(listOf(invoices))
    vi.mocked(stripe.charges.list).mockReturnValue(listOf(charges))
    vi.mocked(stripe.creditNotes.list).mockReturnValue(listOf(creditNotes))
}

function open(organization: Fields = {}) {
    world = organizationWorld({ organizations: [organizationRow({ billing: 'stripe', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', subscription_status: 'active', ...organization }), organizationRow({ id: HAVRE, slug: 'havre', stripe_customer_id: 'cus_2' })] })
    withServiceRole(world)
}

const list = async (cursor: string | null = null) => (await listOrganizationPayments(organizationContext(world), cursor)).payments
const totalOf = (payments: OrganizationPayment[]) => payments.filter(payment => payment.kind !== 'payment' || ['paid', 'refunded', 'partlyRefunded'].includes(payment.status)).reduce((sum, { cents }) => sum + cents, 0)

beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('STRIPE_PRICE_WHATSAPP_SLOT', 'price_whatsapp')
    vi.stubEnv('STRIPE_PRICE_MACHINE_LARGE', 'price_large')
    vi.mocked(stripe.checkout.sessions.list).mockResolvedValue({ data: [] } as never)
    open()
    stripeHas({})
})

describe('who reads the payments of an organization', () => {
    it('refuses a member of the team before anything is asked of Stripe', async () => {
        await expect(listOrganizationPayments(organizationContext(world, { role: 'admin', userId: ADMIN }), null)).rejects.toMatchObject({ code: 'organizationOwnerOnly' })
        expect(stripe.invoices.list).not.toHaveBeenCalled()
    })

    it('reads the customer of the organization of the session, and no other', async () => {
        session.identity.mockResolvedValue({ id: OWNER, email: 'owner@nordlys.test', is_anonymous: false })
        stripeHas({ invoices: [invoice('in_1', day(10, 1))] })
        expect((await readOrganizationPayments(null)).payments).toHaveLength(1)
        for (const read of [stripe.invoices.list, stripe.charges.list, stripe.creditNotes.list]) expect(read).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ customer: 'cus_1' }))
    })

    it('still shows them to the Admin of a suspended organization', async () => {
        open({ status: 'suspended', suspended_by: 'billing' })
        stripeHas({ invoices: [invoice('in_1', day(10, 1))] })
        expect(await list()).toHaveLength(1)
    })

    it('has nothing to show before the first purchase', async () => {
        open({ stripe_customer_id: null })
        expect(await listOrganizationPayments(organizationContext(world), null)).toEqual({ payments: [], next: null })
        expect(stripe.invoices.list).not.toHaveBeenCalled()
    })

    it('fails out loud when Stripe does not answer, never as an empty history', async () => {
        vi.mocked(stripe.invoices.list).mockImplementation(() => {
            throw new Error('Stripe is down')
        })
        await expect(list()).rejects.toThrow('Stripe is down')
    })
})

describe('one line per payment', () => {
    it('shows a charge once when it paid an invoice, with its card', async () => {
        stripeHas({ invoices: [invoice('in_1', day(10, 1))], charges: [charge('ch_1', day(10, 1), 20_000, { payment_intent: 'pi_in_1' })] })
        expect(await list()).toEqual([
            {
                id: 'in_1',
                at: isoDay(10, 1),
                kind: 'payment',
                what: { kind: 'firstMonth', workspaces: 10, from: isoDay(10, 1), to: isoDay(11, 1), proApps: false, machines: false },
                cents: 20_000,
                currency: 'usd',
                status: 'paid',
                card: { brand: 'visa', last4: '4242' },
                retryAt: null,
                documentUrl: 'https://pdf.test/in_1',
                payUrl: null,
            },
        ])
        expect(stripe.checkout.sessions.list).not.toHaveBeenCalled()
    })

    it('names a purchase of credits, once, whatever links its charge to its invoice', async () => {
        vi.useFakeTimers({ toFake: ['Date'], now: day(10, 6) * 1000 })
        const bought = charge('ch_1', day(10, 5), 29_250, { metadata: creditsBought })
        stripeHas({ invoices: [invoice('in_1', day(10, 5), { subscription: null, total: 29_250, intent: 'pi_ch_1' })], charges: [bought] })
        expect(await list()).toMatchObject([{ id: 'in_1', what: { kind: 'credits', credits: 25_000 }, cents: 29_250 }])

        stripeHas({ invoices: [invoice('in_1', day(10, 5), { subscription: null, total: 29_250, intent: null })], charges: [bought] })
        vi.mocked(stripe.checkout.sessions.list).mockResolvedValue({ data: [{ invoice: 'in_1' }] } as never)
        expect(await list()).toMatchObject([{ id: 'in_1', what: { kind: 'credits', credits: 25_000 }, cents: 29_250, card: { last4: '4242' } }])
        vi.useRealTimers()
    })

    it('asks for the session of a purchase only while its invoice may still be on its way', async () => {
        const recent = Math.floor(Date.now() / 1000) - 3_600
        stripeHas({ charges: [charge('ch_1', recent, 29_250, { metadata: creditsBought }), charge('ch_0', recent - 30 * 86_400, 29_250, { metadata: creditsBought })] })
        await list()
        expect(stripe.checkout.sessions.list).toHaveBeenCalledExactlyOnceWith({ payment_intent: 'pi_ch_1', limit: 1 })
    })

    it('shows a charge that has no invoice with its receipt, and not one that was refused', async () => {
        stripeHas({ charges: [charge('ch_1', day(10, 5), 5_000, { metadata: { ...creditsBought, dollars: '50' } }), charge('ch_2', day(10, 4), 5_000, { status: 'failed' })] })
        expect(await list()).toMatchObject([{ id: 'ch_1', what: { kind: 'credits', credits: 5_000 }, status: 'paid', documentUrl: 'https://receipt.test/ch_1' }])
    })

    it('leaves out an invoice still written and one taken back', async () => {
        stripeHas({ invoices: [invoice('in_1', day(10, 1), { status: 'draft' }), invoice('in_2', day(10, 2), { status: 'void' })] })
        expect(await list()).toEqual([])
    })
})

describe('what each invoice was for', () => {
    it('tells the trial, the first month and the months after', async () => {
        stripeHas({
            invoices: [
                invoice('in_3', day(11, 8), { lines: { data: [line('price_white_label', 12, 22_560), line('price_whatsapp', 2, 2_000), line('price_large', 1, 6_000)], has_more: false } }),
                invoice('in_2', day(10, 8)),
                invoice('in_1', day(10, 1), { billing_reason: 'subscription_create', total: 0, lines: { data: [line('price_white_label', 10, 0, { period: { start: day(10, 1), end: day(10, 8) } })], has_more: false } }),
            ],
        })
        expect((await list()).map(({ what, status, cents }) => ({ ...what, status, cents }))).toMatchObject([
            { kind: 'plan', workspaces: 12, proApps: true, machines: true, status: 'paid', cents: 20_000 },
            { kind: 'firstMonth', workspaces: 10, status: 'paid' },
            { kind: 'trialStart', days: 7, status: 'notCharged', cents: 0 },
        ])
    })

    it('counts what a change in the middle of a month added, not what it runs on', async () => {
        stripeHas({ invoices: [invoice('in_1', day(10, 1), { total: 1_240, billing_reason: 'subscription_update', lines: { data: [prorated('price_white_label', 10, -9_000), prorated('price_white_label', 12, 10_240), prorated('price_whatsapp', 1, 500)], has_more: false } })] })
        expect((await list())[0]!.what).toEqual({ kind: 'addOns', addOns: [{ kind: 'workspaces', quantity: 2 }, { kind: 'app', app: 'whatsapp', quantity: 1 }] })
    })

    it('reads every line of a long invoice before it names it', async () => {
        stripeHas({ invoices: [invoice('in_1', day(10, 1), { lines: { data: [prorated('price_whatsapp', 1, 500)], has_more: true } })] })
        vi.mocked(stripe.invoices.listLineItems).mockReturnValue(listOf([prorated('price_whatsapp', 1, 500), line('price_white_label', 10, 19_500)]))
        expect((await list())[0]!.what).toMatchObject({ kind: 'firstMonth', workspaces: 10 })
    })

    it('names the apps pack, and its setup on the first month of a monthly one', async () => {
        const metadata = { kind: 'organization_apps_pack', organization_id: NORDLYS, pack: 'mobile', interval: 'monthly' }
        stripeHas({ invoices: [invoice('in_2', day(11, 1), { subscription: 'sub_apps', metadata }), invoice('in_1', day(10, 1), { subscription: 'sub_apps', metadata, billing_reason: 'subscription_create' })] })
        expect((await list()).map(({ what }) => what)).toEqual([
            { kind: 'apps', pack: 'mobile', interval: 'monthly', setup: false },
            { kind: 'apps', pack: 'mobile', interval: 'monthly', setup: true },
        ])
    })
})

describe('an invoice that was not paid', () => {
    const refused = (fields: InvoiceFields = {}, id = 'in_1') => invoice(id, day(10, 1), { status: 'open', amount_paid: 0, amount_remaining: 20_000, next_payment_attempt: day(10, 4), status_transitions: { paid_at: null }, ...fields })

    it('says when the card is tried again, and where to pay before', async () => {
        stripeHas({ invoices: [refused()], charges: [charge('ch_1', day(10, 1), 20_000, { payment_intent: 'pi_in_1', status: 'failed' })] })
        expect(await list()).toMatchObject([{ status: 'retrying', cents: 20_000, retryAt: isoDay(10, 4), payUrl: 'https://pay.test/in_1', card: { last4: '4242' } }])
    })

    it('is failed once Stripe stopped trying, and only waiting before the first try', async () => {
        stripeHas({ invoices: [refused({ next_payment_attempt: null })] })
        expect(await list()).toMatchObject([{ status: 'failed', retryAt: null }])
        stripeHas({ invoices: [refused({ attempted: false })] })
        expect(await list()).toMatchObject([{ status: 'due' }])
    })

    it('is not offered to pay once its subscription is closed for good', async () => {
        open({ subscription_status: 'canceled' })
        stripeHas({ invoices: [refused({ next_payment_attempt: null }), refused({ subscription: 'sub_old' }, 'in_0')] })
        expect((await list()).map(({ payUrl }) => payUrl)).toEqual([null, null])
    })
})

describe('money given back', () => {
    it('is a line of its own, and the payment says how much of it is left', async () => {
        const refunds = { data: [refund('re_1', day(10, 6), 5_000), refund('re_2', day(10, 7), 3_000, 'pending'), refund('re_3', day(10, 8), 1_000, 'failed')], has_more: false }
        stripeHas({ invoices: [invoice('in_1', day(10, 1))], charges: [charge('ch_1', day(10, 1), 20_000, { payment_intent: 'pi_in_1', refunds })] })
        const payments = await list()
        expect(payments.map(({ id, kind, cents, status }) => ({ id, kind, cents, status }))).toEqual([
            { id: 're_2', kind: 'refund', cents: -3_000, status: 'refunded' },
            { id: 're_1', kind: 'refund', cents: -5_000, status: 'refunded' },
            { id: 'in_1', kind: 'payment', cents: 20_000, status: 'partlyRefunded' },
        ])
        expect(totalOf(payments)).toBe(12_000)
    })

    it('reads every refund of a charge that has many', async () => {
        stripeHas({ charges: [charge('ch_1', day(10, 1), 2_000, { refunds: { data: [refund('re_1', day(10, 2), 1_000)], has_more: true } })] })
        vi.mocked(stripe.refunds.list).mockReturnValue(listOf([refund('re_1', day(10, 2), 1_000), refund('re_0', day(10, 2), 1_000)]))
        const payments = await list()
        expect(payments.find(({ kind }) => kind === 'payment')!.status).toBe('refunded')
        expect(totalOf(payments)).toBe(0)
    })

    it('counts a credit note once: its refund is the line of the card, the rest is kept for the next invoice', async () => {
        const note = { id: 'cn_1', created: day(10, 6), currency: 'usd', invoice: 'in_1', status: 'issued', post_payment_amount: 6_000, pre_payment_amount: 0, out_of_band_amount: null, refunds: [{ amount_refunded: 5_000, refund: 're_1' }], pdf: 'https://pdf.test/cn_1' }
        stripeHas({ invoices: [invoice('in_1', day(10, 1))], charges: [charge('ch_1', day(10, 1), 20_000, { payment_intent: 'pi_in_1', refunds: { data: [refund('re_1', day(10, 6), 5_000)], has_more: false } })], creditNotes: [note, { ...note, id: 'cn_2', status: 'void' }] })
        expect((await list()).map(({ id, kind, cents }) => [id, kind, cents])).toEqual([
            ['re_1', 'refund', -5_000],
            ['cn_1', 'credit', -1_000],
            ['in_1', 'payment', 20_000],
        ])
    })
})

describe('page after page', () => {
    const months = (count: number) => Array.from({ length: count }, (_, index) => invoice(`in_${String(index).padStart(2, '0')}`, day(1, 1) + index * 86_400))

    it('goes back in time without a gap nor a line twice, and stops at the first payment', async () => {
        const invoices = months(30)
        stripeHas({ invoices })
        const seen: string[] = []
        let cursor: string | null = null
        const sizes: number[] = []
        do {
            const page = await listOrganizationPayments(organizationContext(world), cursor)
            seen.push(...page.payments.map(({ id }) => id))
            sizes.push(page.payments.length)
            cursor = page.next
        } while (cursor)
        expect(sizes).toEqual([12, 12, 6])
        expect(seen).toEqual(invoices.map(({ id }) => id).reverse())
    })

    it('does not move when a payment lands between two pages, nor lose one of the same second', async () => {
        const sameSecond = months(14).map(entry => ({ ...entry, created: day(1, 1), status_transitions: { paid_at: day(1, 1) } }))
        stripeHas({ invoices: sameSecond })
        const first = await listOrganizationPayments(organizationContext(world), null)
        stripeHas({ invoices: [...sameSecond, invoice('in_new', day(3, 1))] })
        const second = await listOrganizationPayments(organizationContext(world), first.next)
        expect([...first.payments, ...second.payments].map(({ id }) => id).sort()).toEqual(sameSecond.map(({ id }) => id))
        expect(second.next).toBeNull()
    })

    it('ends exactly on a full page', async () => {
        stripeHas({ invoices: months(12) })
        expect((await listOrganizationPayments(organizationContext(world), null)).next).toBeNull()
    })

    it('refuses a cursor it never gave', async () => {
        await expect(list('sub_1; drop')).rejects.toMatchObject({ code: 'invalidRequest' })
    })
})
