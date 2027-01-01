import type { OrganizationPayment, OrganizationPaymentAddOn, OrganizationPaymentPlan, OrganizationPaymentsPage, OrganizationPaymentStatus, OrganizationPaymentWhat } from '@rerun/contracts'
import { CREDITS_PER_USD, DAY_MS, SLOT_APP_SLUGS } from '@rerun/contracts'
import type Stripe from 'stripe'

import { readAppsPackMetadata } from '@/ee/lib/billing/apps-pack'
import { isReplacementSubscription, wasAlreadyBilled } from '@/ee/lib/billing/currency-change'
import { appOfAddon, isProration, linePriceId } from '@/ee/lib/billing/invoice-items'
import { addonForPriceId, idOf, machineSizeForPriceId, subscriptionIdOfInvoice } from '@/ee/lib/billing/stripe'

const PAYMENTS_PAGE = 12

// Everything Stripe holds of an organization's customer. `checkoutInvoices`: the invoice Checkout wrote
// after a one-off charge, by the id of that charge, when the invoice does not name it itself.
type StripeHistory = { invoices: Stripe.Invoice[]; charges: Stripe.Charge[]; creditNotes: Stripe.CreditNote[]; checkoutInvoices: ReadonlyMap<string, string> }

// `payable`: the subscriptions whose unpaid invoice still changes something once paid. `creditDollars`:
// what a payment bought for the reserve, read from its metadata.
type HistoryReaders = { payable: ReadonlySet<string>; creditDollars: (metadata: Stripe.Metadata | null | undefined) => number | null }

export const REFUND_SETTLED = new Set<Stripe.Refund['status']>(['succeeded', 'pending'])

const isoOf = (seconds: number) => new Date(seconds * 1000).toISOString()

type Lines = { full: Stripe.InvoiceLineItem[]; prorated: Stripe.InvoiceLineItem[] }

function linesOf(invoice: Stripe.Invoice): Lines {
    const lines = invoice.lines?.data ?? []
    return { full: lines.filter(line => !isProration(line)), prorated: lines.filter(isProration) }
}

type LineKind = { kind: 'workspaces' } | { kind: 'app'; app: (typeof SLOT_APP_SLUGS)[number] } | { kind: 'machine'; size: NonNullable<ReturnType<typeof machineSizeForPriceId>> }

// An agency keeps the price it subscribed on, so its workspaces are the price that is no add-on.
function lineKindOf(line: Stripe.InvoiceLineItem): LineKind | null {
    const priceId = linePriceId(line)
    if (!priceId) return null
    const size = machineSizeForPriceId(priceId)
    if (size) return { kind: 'machine', size }
    const addon = addonForPriceId(priceId)
    if (!addon) return { kind: 'workspaces' }
    const app = SLOT_APP_SLUGS.find(slug => slug === appOfAddon(addon))
    return app ? { kind: 'app', app } : null
}

function planOf({ full }: Lines): OrganizationPaymentPlan | null {
    const kinds = full.map(line => ({ line, kind: lineKindOf(line)?.kind }))
    const seats = kinds.filter(({ kind }) => kind === 'workspaces').map(({ line }) => line)
    const [first] = seats
    if (!first) return null
    return {
        workspaces: seats.reduce((sum, line) => sum + (line.quantity ?? 0), 0),
        from: isoOf(first.period.start),
        to: isoOf(first.period.end),
        proApps: kinds.some(({ kind }) => kind === 'app'),
        machines: kinds.some(({ kind }) => kind === 'machine'),
    }
}

// A change in the middle of a month gives back the unused time of the old count and charges the new
// one: what was added is the difference.
function addOnsOf({ prorated }: Lines): OrganizationPaymentAddOn[] {
    const added = new Map<string, { kind: LineKind; quantity: number }>()
    for (const line of prorated) {
        const kind = lineKindOf(line)
        if (!kind) continue
        const key = kind.kind === 'app' ? kind.app : kind.kind === 'machine' ? kind.size : kind.kind
        const change = (line.quantity ?? 0) * (line.amount < 0 ? -1 : 1)
        added.set(key, { kind, quantity: (added.get(key)?.quantity ?? 0) + change })
    }
    return [...added.values()].filter(({ quantity }) => quantity > 0).map(({ kind, quantity }) => ({ ...kind, quantity }))
}

// A subscription opens on an invoice of nothing for a trial, and for a change of currency too: the new one
// charges once the time paid on the old one is over.
function opensUnpaid(invoice: Stripe.Invoice): boolean {
    return invoice.billing_reason === 'subscription_create' && invoice.total === 0
}

const subscriptionOf = (invoice: Stripe.Invoice) => ({ metadata: invoice.parent?.subscription_details?.metadata ?? {} })

// The first invoice each subscription really charged a month of.
function firstMonths(invoices: Stripe.Invoice[]): Set<string> {
    const first = new Map<string, Stripe.Invoice>()
    for (const invoice of invoices) {
        const subscriptionId = subscriptionIdOfInvoice(invoice)
        if (!subscriptionId || opensUnpaid(invoice) || wasAlreadyBilled(subscriptionOf(invoice)) || !planOf(linesOf(invoice))) continue
        const known = first.get(subscriptionId)
        if (!known || invoice.created < known.created) first.set(subscriptionId, invoice)
    }
    return new Set([...first.values()].map(invoice => invoice.id))
}

function whatOfInvoice(invoice: Stripe.Invoice, charge: Stripe.Charge | undefined, isFirstMonth: boolean, creditDollars: HistoryReaders['creditDollars']): OrganizationPaymentWhat {
    const dollars = creditDollars(invoice.metadata) ?? creditDollars(charge?.metadata)
    if (dollars !== null) return { kind: 'credits', credits: dollars * CREDITS_PER_USD }

    const apps = readAppsPackMetadata(invoice.parent?.subscription_details?.metadata)
    if (apps) return { kind: 'apps', pack: apps.pack, interval: apps.interval, setup: apps.interval === 'monthly' && invoice.billing_reason === 'subscription_create' }

    const lines = linesOf(invoice)
    const label = invoice.description ?? invoice.lines?.data[0]?.description ?? null
    if (!subscriptionIdOfInvoice(invoice)) return { kind: 'other', label }

    const plan = planOf(lines)
    if (opensUnpaid(invoice) && isReplacementSubscription(subscriptionOf(invoice))) return { kind: 'planChange' }
    if (opensUnpaid(invoice)) {
        const period = lines.full[0]?.period
        return { kind: 'trialStart', days: period ? Math.round(((period.end - period.start) * 1000) / DAY_MS) : 0 }
    }
    if (plan) return { kind: isFirstMonth ? 'firstMonth' : 'plan', ...plan }
    const addOns = addOnsOf(lines)
    return addOns.length > 0 ? { kind: 'addOns', addOns } : { kind: 'planChange' }
}

const settledRefunds = (charge: Stripe.Charge) => (charge.refunds?.data ?? []).filter(refund => REFUND_SETTLED.has(refund.status))

function paidStatus(cents: number, charges: Stripe.Charge[]): OrganizationPaymentStatus {
    if (cents <= 0) return 'notCharged'
    const refunded = charges.flatMap(settledRefunds).reduce((sum, refund) => sum + refund.amount, 0)
    if (refunded <= 0) return 'paid'
    return refunded >= cents ? 'refunded' : 'partlyRefunded'
}

function invoiceStatus(invoice: Stripe.Invoice, charges: Stripe.Charge[]): OrganizationPaymentStatus {
    if (invoice.status === 'paid') return paidStatus(invoice.amount_paid, charges)
    if (invoice.status === 'uncollectible') return 'failed'
    if (!invoice.attempted) return 'due'
    return invoice.next_payment_attempt ? 'retrying' : 'failed'
}

function cardOf(charge: Stripe.Charge | undefined): OrganizationPayment['card'] {
    const card = charge?.payment_method_details?.card
    return card?.brand && card.last4 ? { brand: card.brand, last4: card.last4 } : null
}

function rowOfInvoice(invoice: Stripe.Invoice, charges: Stripe.Charge[], isFirstMonth: boolean, { payable, creditDollars }: HistoryReaders): OrganizationPayment {
    const latest = charges.toSorted((a, b) => b.created - a.created)[0]
    const paid = invoice.status === 'paid'
    const status = invoiceStatus(invoice, charges)
    const subscriptionId = subscriptionIdOfInvoice(invoice)
    const paysSomething = invoice.status === 'open' && (!subscriptionId || payable.has(subscriptionId))
    return {
        id: invoice.id,
        at: isoOf((paid ? invoice.status_transitions.paid_at : null) ?? invoice.created),
        kind: 'payment',
        what: whatOfInvoice(invoice, latest, isFirstMonth, creditDollars),
        cents: paid ? invoice.amount_paid : invoice.amount_remaining,
        currency: invoice.currency,
        status,
        card: cardOf(latest),
        retryAt: status === 'retrying' && invoice.next_payment_attempt ? isoOf(invoice.next_payment_attempt) : null,
        documentUrl: invoice.invoice_pdf ?? invoice.hosted_invoice_url ?? null,
        payUrl: paysSomething ? (invoice.hosted_invoice_url ?? null) : null,
    }
}

function rowOfCharge(charge: Stripe.Charge, creditDollars: HistoryReaders['creditDollars']): OrganizationPayment {
    const dollars = creditDollars(charge.metadata)
    return {
        id: charge.id,
        at: isoOf(charge.created),
        kind: 'payment',
        what: dollars === null ? { kind: 'other', label: charge.description } : { kind: 'credits', credits: dollars * CREDITS_PER_USD },
        cents: charge.amount_captured,
        currency: charge.currency,
        status: paidStatus(charge.amount_captured, [charge]),
        card: cardOf(charge),
        retryAt: null,
        documentUrl: charge.receipt_url,
        payUrl: null,
    }
}

function rowOfRefund(refund: Stripe.Refund, charge: Stripe.Charge, of: OrganizationPayment): OrganizationPayment {
    return { ...of, id: refund.id, at: isoOf(refund.created), kind: 'refund', cents: -refund.amount, currency: refund.currency, status: 'refunded', card: cardOf(charge), retryAt: null, documentUrl: charge.receipt_url, payUrl: null }
}

// What a credit note gave back to the customer's balance. Its refunds to the card are already lines of
// their own, read from the charge.
function creditedCents(note: Stripe.CreditNote): number {
    const toCard = note.refunds.reduce((sum, refund) => sum + refund.amount_refunded, 0)
    return note.post_payment_amount - toCard - (note.out_of_band_amount ?? 0)
}

function rowOfCreditNote(note: Stripe.CreditNote, cents: number, of: OrganizationPayment): OrganizationPayment {
    return { ...of, id: note.id, at: isoOf(note.created), kind: 'credit', cents: -cents, currency: note.currency, status: 'credited', card: null, retryAt: null, documentUrl: note.pdf, payUrl: null }
}

type PaymentIds = { intents: string[]; charges: string[] }

function paymentIdsOf(invoice: Stripe.Invoice): PaymentIds {
    const payments = (invoice.payments?.data ?? []).map(entry => entry.payment)
    return { intents: payments.flatMap(payment => idOf(payment.payment_intent) ?? []), charges: payments.flatMap(payment => idOf(payment.charge) ?? []) }
}

// The charges of each invoice, and the ones that went through and no invoice claims.
export function chargesByInvoice({ invoices, charges, checkoutInvoices }: Omit<StripeHistory, 'creditNotes'>): { byInvoice: Map<string, Stripe.Charge[]>; alone: Stripe.Charge[] } {
    const known = new Set(invoices.map(invoice => invoice.id))
    const byIntent = new Map<string, string>()
    const byCharge = new Map<string, string>()
    for (const invoice of invoices) {
        const ids = paymentIdsOf(invoice)
        for (const id of ids.intents) byIntent.set(id, invoice.id)
        for (const id of ids.charges) byCharge.set(id, invoice.id)
    }
    const byInvoice = new Map<string, Stripe.Charge[]>()
    const alone: Stripe.Charge[] = []
    for (const charge of charges) {
        const invoiceId = byCharge.get(charge.id) ?? byIntent.get(idOf(charge.payment_intent) ?? '') ?? checkoutInvoices.get(charge.id)
        if (invoiceId && known.has(invoiceId)) byInvoice.set(invoiceId, [...(byInvoice.get(invoiceId) ?? []), charge])
        else if (charge.status === 'succeeded') alone.push(charge)
    }
    return { byInvoice, alone }
}

// Newest first, one line per invoice, per charge that has none, per refund and per credit note.
export function paymentsOf(history: StripeHistory, readers: HistoryReaders): OrganizationPayment[] {
    const { invoices, creditNotes } = history
    const shown = invoices.filter(invoice => invoice.status !== 'draft' && invoice.status !== 'void')
    const { byInvoice, alone } = chargesByInvoice(history)
    const first = firstMonths(shown)

    const rows: OrganizationPayment[] = []
    const invoiceRows = new Map<string, OrganizationPayment>()
    const addRefunds = (of: OrganizationPayment, refunded: Stripe.Charge[]) => {
        for (const charge of refunded) for (const refund of settledRefunds(charge)) rows.push(rowOfRefund(refund, charge, of))
    }
    for (const invoice of shown) {
        const own = byInvoice.get(invoice.id) ?? []
        const row = rowOfInvoice(invoice, own, first.has(invoice.id), readers)
        invoiceRows.set(invoice.id, row)
        rows.push(row)
        addRefunds(row, own)
    }
    for (const charge of alone) {
        const row = rowOfCharge(charge, readers.creditDollars)
        rows.push(row)
        addRefunds(row, [charge])
    }
    for (const note of creditNotes) {
        const row = invoiceRows.get(idOf(note.invoice) ?? '')
        const cents = creditedCents(note)
        if (row && note.status !== 'void' && cents > 0) rows.push(rowOfCreditNote(note, cents, row))
    }
    return rows.toSorted(newestFirst)
}

const newestFirst = (a: OrganizationPayment, b: OrganizationPayment) => Date.parse(b.at) - Date.parse(a.at) || (a.id < b.id ? 1 : -1)

const cursorOf = ({ at, id }: OrganizationPayment) => `${Date.parse(at)}_${id}`

function readCursor(cursor: string): { time: number; id: string } | null {
    const [, time, id] = /^(\d{1,15})_(\w{1,255})$/.exec(cursor) ?? []
    return time && id ? { time: Number(time), id } : null
}

// The page after `cursor`, the last line of the one before: a payment made in between moves nothing.
// Null for a cursor that is none of ours.
export function pageOfPayments(payments: OrganizationPayment[], cursor: string | null, size = PAYMENTS_PAGE): OrganizationPaymentsPage | null {
    const from = cursor === null ? null : readCursor(cursor)
    if (cursor !== null && !from) return null
    const rest = from ? payments.filter(({ at, id }) => Date.parse(at) < from.time || (Date.parse(at) === from.time && id < from.id)) : payments
    const page = rest.slice(0, size)
    const last = page.at(-1)
    return { payments: page, next: last && rest.length > size ? cursorOf(last) : null }
}
