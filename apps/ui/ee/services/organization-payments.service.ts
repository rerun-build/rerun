import 'server-only'
import type { OrganizationPaymentsPage } from '@rerun/contracts'
import type Stripe from 'stripe'

import { AuthorizationError } from '@/app/api/_auth/errors'
import { chargesByInvoice, pageOfPayments, paymentsOf } from '@/ee/lib/billing/organization-payments'
import { idOf, stripe } from '@/ee/lib/billing/stripe'
import { requireOrganizationContext, type OrganizationContext } from '@/ee/services/organization-context.service'
import { readPurchaseMetadata } from '@/ee/services/organization-credit-purchase.service'
import { AppError } from '@/lib/i18n/action-error'
import { selectSingle } from '@/supabase/supabase-helpers'

// What an organization paid Rerun, read from Stripe alone: the invoices of its plan and its apps, the
// credits it bought, and what was given back. Nothing of it is kept here.

const STRIPE_PAGE = 100

// Stripe cancelled these for good: paying what they still ask brings nothing back.
const CLOSED_STATUSES: readonly string[] = ['canceled', 'incomplete_expired']

async function everyItem<T>(list: AsyncIterable<T>): Promise<T[]> {
    const items: T[] = []
    for await (const item of list) items.push(item)
    return items
}

async function readBuyer({ supabase, organization }: OrganizationContext) {
    const { data, error } = await selectSingle(supabase, 'organizations', ['stripe_customer_id', 'stripe_subscription_id', 'subscription_status', 'apps_pack_subscription_id'] as const, { id: organization.id })
    if (error || !data) throw new Error(`Could not read the Stripe customer of an organization: ${error?.message ?? 'no row'}`)
    return data
}

// A charge refunded more than ten times carries only its last ten.
async function withEveryRefund(charge: Stripe.Charge): Promise<Stripe.Charge> {
    if (!charge.refunds?.has_more) return charge
    return { ...charge, refunds: { ...charge.refunds, data: await everyItem(stripe.refunds.list({ charge: charge.id, limit: STRIPE_PAGE })), has_more: false } }
}

// An invoice lists its first ten lines, the changes of the month before the plan itself.
async function withEveryLine(invoice: Stripe.Invoice): Promise<Stripe.Invoice> {
    if (!invoice.lines?.has_more) return invoice
    return { ...invoice, lines: { ...invoice.lines, data: await everyItem(stripe.invoices.listLineItems(invoice.id, { limit: STRIPE_PAGE })), has_more: false } }
}

// Long past the time Stripe takes to write the invoice of a purchase.
const INVOICE_NAMED_WITHIN_MS = 7 * 24 * 60 * 60 * 1000

const mayLackItsInvoice = ({ metadata, created }: Stripe.Charge) => readPurchaseMetadata(metadata) !== null && Date.now() - created * 1000 < INVOICE_NAMED_WITHIN_MS

// The invoice of a credits purchase is written after its charge and may not name it yet: its Checkout
// session says which one it is, so the purchase is never shown twice.
async function checkoutInvoicesOf(charges: Stripe.Charge[]): Promise<Map<string, string>> {
    const found = await Promise.all(
        charges.filter(mayLackItsInvoice).map(async charge => {
            const intent = idOf(charge.payment_intent)
            const session = intent ? (await stripe.checkout.sessions.list({ payment_intent: intent, limit: 1 })).data[0] : undefined
            const invoiceId = idOf(session?.invoice)
            return invoiceId ? ([charge.id, invoiceId] as const) : null
        }),
    )
    return new Map(found.filter(entry => entry !== null))
}

// Its Admins alone: a member of the team sees neither the card nor what the agency pays. A suspended
// organization still reads its own invoices.
export async function listOrganizationPayments(ctx: OrganizationContext, cursor: string | null): Promise<OrganizationPaymentsPage> {
    if (ctx.role !== 'owner') throw new AuthorizationError('organizationOwnerOnly')
    const buyer = await readBuyer(ctx)
    const customer = buyer.stripe_customer_id
    if (!customer) return { payments: [], next: null }

    const [listedInvoices, listedCharges, creditNotes] = await Promise.all([
        everyItem(stripe.invoices.list({ customer, limit: STRIPE_PAGE, expand: ['data.payments'] })),
        everyItem(stripe.charges.list({ customer, limit: STRIPE_PAGE, expand: ['data.refunds'] })),
        everyItem(stripe.creditNotes.list({ customer, limit: STRIPE_PAGE })),
    ])
    const [invoices, charges] = await Promise.all([Promise.all(listedInvoices.map(withEveryLine)), Promise.all(listedCharges.map(withEveryRefund))])
    const checkoutInvoices = await checkoutInvoicesOf(chargesByInvoice({ invoices, charges, checkoutInvoices: new Map() }).alone)

    const plan = buyer.stripe_subscription_id && !CLOSED_STATUSES.includes(buyer.subscription_status ?? '') ? [buyer.stripe_subscription_id] : []
    const payable = new Set([...plan, ...(buyer.apps_pack_subscription_id ? [buyer.apps_pack_subscription_id] : [])])
    const page = pageOfPayments(paymentsOf({ invoices, charges, creditNotes, checkoutInvoices }, { payable, creditDollars: metadata => readPurchaseMetadata(metadata)?.dollars ?? null }), cursor)
    if (!page) throw new AppError('invalidRequest')
    return page
}

export async function readOrganizationPayments(cursor: string | null): Promise<OrganizationPaymentsPage> {
    return listOrganizationPayments(await requireOrganizationContext('owner'), cursor)
}
