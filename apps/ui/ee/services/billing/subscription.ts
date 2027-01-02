import { requireWorkspaceId } from '@/app/api/_auth/ownership'
import { INCLUDED_MACHINE_SIZE, ZERO_QUANTITIES, baseLimitsToColumns, compareMachineSizes, currencyOf, largerMachineSize, otherCurrency, parseMachineSize, type AddonKey, type AddonQuantities, type BillingInterval, type Currency, type MachineSize, type WorkspaceLimitColumns } from '@/ee/lib/billing/plans'
import { cancelFlowPhase, retentionOfferOfCoupon, type CancelPhase, type RetentionCouponKind } from '@/ee/lib/billing/cancel-flow'
import { pendingCurrencyChange, type CurrencyLock, type PendingCurrencyChange } from '@/ee/lib/billing/currency-change'
import { isTemplateSubscription, stripeTimestampIso } from '@/ee/lib/billing/marketplace'
import { invoiceItemsOf, type InvoiceItems } from '@/ee/lib/billing/invoice-items'
import { addonForPriceId, intervalOfItems, isBasePriceId, isYearlyBasePriceId, legacyBaseDiscountCents, legacySlotAppForPriceId, machineOfItems, machineSizeForPriceId, quantitiesFromItems, stripe } from '@/ee/lib/billing/stripe'
import { isStoreBilled } from '@/ee/lib/billing/ownership'
import { PARTNER_OFFERS, isPartnerOfferSlug, type MachineReading } from '@rerun/contracts'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { AppError } from '@/lib/i18n/action-error'
import { selectSingle } from '@/supabase/supabase-helpers'
import { readMachine } from '@rerun/cloud/engines'
import type Stripe from 'stripe'
import { type BusinessDetails, businessDetailsOf } from './business-details'
import { CURRENCY_LOCK_EXPAND, currencyLock } from './currency-lock'
import { type FullPlanSelection } from './selection'

// What Stripe charges. Link holds the card itself and only tells its email.
export type SavedCard = { kind: 'card'; brand: string; last4: string; expMonth: number; expYear: number } | { kind: 'link'; email: string | null }

export type SubscriptionState = {
    entitled: boolean
    status: Stripe.Subscription.Status
    quantities: AddonQuantities
    interval: BillingInterval
    // What the subscription bills in, frozen for as long as it runs: every amount below is in it.
    currency: Currency
    // Changed since the last invoice, which was in `from`: the one of `at` is the first in `currency`.
    pendingCurrency: PendingCurrencyChange | null
    // Why the currency cannot be changed right now.
    currencyLock: CurrencyLock | null
    // The machine size the subscription pays for, and what the machine has right now: they differ while
    // a resize is under way. null where machines are not sold in sizes.
    machineSize: MachineSize
    machine: MachineReading | null
    // What the workspace runs on this period: a smaller size or fewer packs bought back land at the
    // renewal, until then it keeps these.
    heldMachine: { machineSize: MachineSize; storagePacks: number }
    // Storage the team gave the workspace for free, in GB, on top of its size and its packs.
    giftedStorageGib: number
    // A switch to monthly waiting for the end of the paid year, with the plan it lands on.
    pendingSwitch: { selection: FullPlanSelection; at: string } | null
    // Flat amount taken off the list price on every invoice of the current interval, for a workspace
    // grandfathered on a legacy base price or holding a permanent promo on the whole subscription.
    monthlyDiscountCents: number
    // Flat amount a promo limited to one add-on takes off each invoice, as long as that add-on is kept.
    addonDiscountCents: Record<AddonKey, number>
    // Columns that are currently higher than what the live subscription pays for: a
    // downgrade landing at the next renewal.
    pendingDowngrade: Partial<Pick<WorkspaceLimitColumns, 'rerun_budget_micros'> & { machine_size: MachineSize; storage_packs: number }>
    periodEnd: string | null
    card: SavedCard | null
    // What the next invoice bills, tax included. null once the plan is set to end.
    nextInvoice: { at: string; amountCents: number } | null
    // The invoice a failed payment left open, for the past-due card form.
    openInvoice: { amountCents: number; currency: string; createdAt: string } | null
    // False only on a trial started without a card before 2026-09-05 that has not been through the
    // setup Checkout yet: the dialog shows the add-a-card call to action off this, and add-on
    // purchases are refused without one. A trial out of Checkout always has a card.
    hasPaymentMethod: boolean
    // Cancellation already requested: the subscription runs to the end of the period and stops.
    // Nothing that bills a new cycle is offered on top of that.
    cancelAtPeriodEnd: boolean
    // A pause taken from the cancel flow, under way or still to start: Stripe voids every invoice
    // until it ends, so nothing is sold on top of it until the plan is resumed.
    paused: boolean
    // Where the cancel flow can be opened from, and which one. null for a trial without a card,
    // which ends on its own.
    cancelPhase: CancelPhase | null
    // A retention offer claimed and still waiting for the invoice it discounts.
    retentionOffer: RetentionCouponKind | null
    // A partner's offer still covering the renewals, until the first one the card pays.
    partnerOffer: { name: string; endsAt: string } | null
    business: BusinessDetails
}

export const PARTNER_OFFER_KIND = 'partner_offer'
export const PARTNER_OFFER_COUPON_PREFIX = 'rerun_partner_'

// The offer's months are paid up front: its coupon takes the plan's price off every renewal until the
// discount ends, the first renewal billed in full. Read off the discount Stripe applies, never computed
// from the anchor, which a pause or a switch to yearly moves. The discounts must be expanded.
// A plan switched to yearly pays its year: what is left of the discount covers no monthly renewal.
export function partnerOfferOf(subscription: Stripe.Subscription, now = new Date()): SubscriptionState['partnerOffer'] {
    const partner = subscription.metadata?.partner ?? ''
    if (subscription.metadata?.kind !== PARTNER_OFFER_KIND || !isPartnerOfferSlug(partner)) return null
    if (intervalOfItems(subscription.items.data) === 'yearly') return null
    for (const discount of subscription.discounts ?? []) {
        if (typeof discount === 'string' || !discount.end || discount.end * 1000 <= now.getTime()) continue
        const coupon = discount.source?.coupon
        const couponId = typeof coupon === 'string' ? coupon : coupon?.id
        if (couponId?.startsWith(`${PARTNER_OFFER_COUPON_PREFIX}${partner}_`)) return { name: PARTNER_OFFERS[partner].name, endsAt: new Date(discount.end * 1000).toISOString() }
    }
    return null
}

// Only flat, never-ending coupons count: a percentage or a time-limited promo would make the
// figure shown next to the plan wrong the day it lapses, and the list price is the safe default.
//
// A coupon holds one amount per currency it was written in, and none of them can be read as another:
// doing so would be wrong by the exchange rate.
function permanentCouponCents(coupon: Stripe.Coupon, currency: Currency): number {
    if (coupon.duration !== 'forever') return 0
    if (coupon.currency === currency) return coupon.amount_off ?? 0
    return coupon.currency_options?.[currency]?.amount_off ?? 0
}

// A coupon limited to products is applied by Stripe to the items of those products only: none on the
// subscription (a slot offered, then removed) and it takes $0 off, only the items of one add-on and it
// lasts as long as that add-on is kept.
function couponTarget(coupon: Stripe.Coupon, items: Stripe.SubscriptionItem[]): 'plan' | AddonKey | null {
    const products = coupon.applies_to?.products
    if (!products) return 'plan'
    const covered = items.filter(item => {
        const product = item.price?.product
        return !!product && products.includes(typeof product === 'string' ? product : product.id)
    })
    if (covered.length === 0) return null
    const addons = new Set(covered.map(item => addonForPriceId(item.price?.id)))
    const [addon] = addons
    return addons.size === 1 && addon ? addon : 'plan'
}

function permanentDiscounts(subscription: Stripe.Subscription): Pick<SubscriptionState, 'monthlyDiscountCents' | 'addonDiscountCents'> {
    const currency = currencyOf(subscription.currency)
    const discounts = { monthlyDiscountCents: 0, addonDiscountCents: { ...ZERO_QUANTITIES } }
    for (const discount of subscription.discounts ?? []) {
        const coupon = typeof discount === 'string' ? null : discount.source?.coupon
        if (!coupon || typeof coupon === 'string') continue
        const target = couponTarget(coupon, subscription.items.data)
        if (target === 'plan') discounts.monthlyDiscountCents += permanentCouponCents(coupon, currency)
        else if (target) discounts.addonDiscountCents[target] += permanentCouponCents(coupon, currency)
    }
    return discounts
}

// Live subscription state for the billing dialog: current paid quantities plus any
// downgrade held until renewal (workspace columns higher than the derived limits).
export async function getSubscriptionState(): Promise<SubscriptionState | null> {
    const workspaceId = await requireWorkspaceId()
    const supabase = createServiceRoleClient()
    const { data: workspace } = await selectSingle(
        supabase,
        'workspaces',
        ['stripe_subscription_id', 'subscription_status', 'current_period_end', 'rerun_budget_micros', 'machine_size', 'storage_packs', 'gifted_storage_gib', 'billing_provider'] as const,
        { id: workspaceId },
    )
    // The Stripe subscription a store-billed workspace may still point at is the plan it held before.
    if (!workspace?.stripe_subscription_id || isStoreBilled(workspace)) return null

    const subscription = await stripe.subscriptions.retrieve(workspace.stripe_subscription_id, {
        expand: ['discounts.source.coupon.applies_to', 'customer.invoice_settings.default_payment_method', 'customer.tax_ids', 'default_payment_method', ...CURRENCY_LOCK_EXPAND],
    })
    const { hasBase, quantities } = quantitiesFromItems(subscription.items.data)
    if (!hasBase) return null

    const customer = typeof subscription.customer === 'string' || subscription.customer.deleted ? null : subscription.customer
    const paymentMethod = subscription.default_payment_method ?? customer?.invoice_settings?.default_payment_method ?? null
    const hasPaymentMethod = !!paymentMethod

    const derived = baseLimitsToColumns()
    const machineSize = machineOfItems(subscription.items.data).size
    const pendingDowngrade: SubscriptionState['pendingDowngrade'] = {}
    if (subscription.status !== 'trialing' && workspace.rerun_budget_micros > derived.rerun_budget_micros) pendingDowngrade.rerun_budget_micros = derived.rerun_budget_micros
    if (compareMachineSizes(parseMachineSize(workspace.machine_size), machineSize) > 0) pendingDowngrade.machine_size = machineSize
    if (workspace.storage_packs > quantities.storage_pack) pendingDowngrade.storage_packs = quantities.storage_pack

    const { monthlyDiscountCents, addonDiscountCents } = permanentDiscounts(subscription)
    const currency = currencyOf(subscription.currency)
    const [pendingSwitch, nextInvoice, openInvoice, machine, lock] = await Promise.all([
        readPendingSwitch(subscription),
        subscription.cancel_at_period_end ? null : readNextInvoice(subscription),
        subscription.status === 'past_due' ? readOpenInvoice(subscription) : null,
        readMachine(workspaceId),
        currencyLock(subscription, otherCurrency(currency)),
    ])

    return {
        entitled: subscription.status === 'active' || subscription.status === 'trialing',
        status: subscription.status,
        quantities,
        interval: intervalOfItems(subscription.items.data),
        currency,
        pendingCurrency: pendingCurrencyChange(subscription),
        currencyLock: lock,
        machineSize,
        machine,
        heldMachine: { machineSize: largerMachineSize(parseMachineSize(workspace.machine_size), machineSize), storagePacks: Math.max(workspace.storage_packs, quantities.storage_pack) },
        giftedStorageGib: workspace.gifted_storage_gib,
        pendingSwitch,
        monthlyDiscountCents: monthlyDiscountCents + legacyBaseDiscountCents(subscription),
        addonDiscountCents,
        pendingDowngrade,
        periodEnd: workspace.current_period_end,
        card: savedCard(paymentMethod),
        nextInvoice,
        openInvoice,
        hasPaymentMethod,
        cancelAtPeriodEnd: subscription.cancel_at_period_end,
        paused: !!subscription.pause_collection,
        cancelPhase: cancelFlowPhase(subscription.status, hasPaymentMethod),
        retentionOffer: pendingRetentionOffer(subscription),
        partnerOffer: partnerOfferOf(subscription),
        business: businessDetailsOf(customer),
    }
}

export function savedCard(paymentMethod: string | Stripe.PaymentMethod | null): SavedCard | null {
    if (!paymentMethod || typeof paymentMethod === 'string') return null
    if (paymentMethod.link) return { kind: 'link', email: paymentMethod.link.email ?? null }
    if (!paymentMethod.card) return null
    const { brand, last4, exp_month, exp_year } = paymentMethod.card
    return { kind: 'card', brand, last4, expMonth: exp_month, expYear: exp_year }
}

// Best effort: the dialog still opens on a plan whose upcoming invoice Stripe cannot preview.
export async function readNextInvoice(subscription: Stripe.Subscription): Promise<SubscriptionState['nextInvoice']> {
    try {
        const invoice = await stripe.invoices.createPreview({ subscription: subscription.id })
        const at = stripeTimestampIso(invoice.next_payment_attempt ?? invoice.period_end)
        return at ? { at, amountCents: invoice.amount_due } : null
    } catch (err) {
        console.error('[billing] could not preview the next invoice', err)
        return null
    }
}

async function readOpenInvoice(subscription: Stripe.Subscription): Promise<SubscriptionState['openInvoice']> {
    const { data } = await stripe.invoices.list({ subscription: subscription.id, status: 'open', limit: 1 })
    const invoice = data[0]
    return invoice ? { amountCents: invoice.amount_due, currency: invoice.currency, createdAt: new Date(invoice.created * 1000).toISOString() } : null
}

export type InvoiceSummary = { id: string; createdAt: string; amountCents: number; currency: string; status: string; pdfUrl: string | null; hostedUrl: string | null } & InvoiceItems

export async function listInvoices(): Promise<InvoiceSummary[]> {
    const workspaceId = await requireWorkspaceId()
    const supabase = createServiceRoleClient()
    const { data: workspace } = await selectSingle(supabase, 'workspaces', ['stripe_customer_id'] as const, { id: workspaceId })
    if (!workspace?.stripe_customer_id) return []

    const { data } = await stripe.invoices.list({ customer: workspace.stripe_customer_id, limit: 12 })
    return data
        .filter(invoice => invoice.id && invoice.status !== 'draft' && invoice.status !== 'void')
        .map(invoice => ({
            id: invoice.id!,
            createdAt: new Date(invoice.created * 1000).toISOString(),
            amountCents: invoice.total,
            currency: invoice.currency,
            status: invoice.status ?? 'open',
            pdfUrl: invoice.invoice_pdf ?? null,
            hostedUrl: invoice.hosted_invoice_url ?? null,
            ...invoiceItemsOf(invoice, { isBasePriceId, addonForPriceId, machineSizeForPriceId, legacySlotAppForPriceId }),
        }))
}

function pendingRetentionOffer(subscription: Stripe.Subscription): RetentionCouponKind | null {
    for (const discount of subscription.discounts ?? []) {
        const coupon = typeof discount === 'string' ? null : discount.source?.coupon
        const kind = retentionOfferOfCoupon(typeof coupon === 'string' ? coupon : coupon?.id)
        if (kind) return kind
    }
    return null
}

// A plan the mobile app's store bills is changed and cancelled in that store only: every Stripe action
// on the plan refuses it, before anything reaches Stripe. Credit and options stay on sale beside it.
export function assertNotStoreBilled(workspace: { billing_provider: string | null; subscription_status: string | null } | null | undefined): void {
    if (isStoreBilled(workspace)) throw new AppError('storeManaged', { store: workspace!.billing_provider! })
}

// Load the plan subscription the caller is allowed to edit, with the same guards for the
// preview and the update: quoting an amount on a subscription the update would refuse is
// worse than refusing upfront.
//
// `allowPastDue` opens the card form to a failed payment, the one change a past-due plan can take.
export async function requireEditablePlanSubscription({ allowPastDue = false }: { allowPastDue?: boolean } = {}): Promise<{ workspaceId: number; subscription: Stripe.Subscription }> {
    const workspaceId = await requireWorkspaceId()
    const supabase = createServiceRoleClient()
    const { data: workspace } = await selectSingle(supabase, 'workspaces', ['stripe_subscription_id', 'subscription_status', 'billing_provider'] as const, { id: workspaceId })

    // Changing, pausing or cancelling the Stripe plan it held before would bill a second plan beside the store's.
    assertNotStoreBilled(workspace)
    if (!workspace?.stripe_subscription_id) throw new AppError('noActiveSubscription')
    const editable = workspace.subscription_status === 'active' || workspace.subscription_status === 'trialing' || (allowPastDue && workspace.subscription_status === 'past_due')
    if (!editable) throw new AppError('subscriptionNotActive')

    const subscription = await stripe.subscriptions.retrieve(workspace.stripe_subscription_id)
    if (isTemplateSubscription(subscription)) throw new AppError('noPlanSubscription')
    const { hasBase } = quantitiesFromItems(subscription.items.data)
    if (!hasBase) throw new AppError('noPlanSubscription')

    return { workspaceId, subscription }
}

async function readPendingSwitch(subscription: Stripe.Subscription): Promise<SubscriptionState['pendingSwitch']> {
    if (!subscription.schedule) return null
    const scheduleId = typeof subscription.schedule === 'string' ? subscription.schedule : subscription.schedule.id
    const schedule = await stripe.subscriptionSchedules.retrieve(scheduleId)
    const next = schedule.phases.find(phase => phase.start_date > Date.now() / 1000)
    if (!next) return null

    const quantities: AddonQuantities = { ...ZERO_QUANTITIES }
    let interval: BillingInterval = 'monthly'
    let machineSize: MachineSize = INCLUDED_MACHINE_SIZE
    for (const item of next.items) {
        const priceId = typeof item.price === 'string' ? item.price : item.price.id
        if (isYearlyBasePriceId(priceId)) interval = 'yearly'
        const addon = addonForPriceId(priceId)
        if (addon) quantities[addon] += item.quantity ?? 0
        const size = machineSizeForPriceId(priceId)
        if (size) machineSize = largerMachineSize(machineSize, size)
    }
    return { selection: { quantities, interval, machineSize }, at: new Date(next.start_date * 1000).toISOString() }
}

export async function subscriptionHasPaymentMethod(subscription: Stripe.Subscription): Promise<boolean> {
    if (subscription.default_payment_method) return true
    const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id
    const customer = await stripe.customers.retrieve(customerId)
    return !customer.deleted && !!customer.invoice_settings?.default_payment_method
}
