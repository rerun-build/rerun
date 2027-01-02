import { currencyOf, sleep, type Currency } from '@rerun/contracts'
import type Stripe from 'stripe'

import { SAAS_TAX_CODE } from './plans'
import { idOf, isLegacyPlanItemPriceId } from './stripe'

// Stripe freezes the currency of a subscription: changing it means cancelling the subscription and
// opening the same one in the other currency, on the date the paid period ends. Everything the pair
// carries to be told apart from a real cancellation and a real sale is written here.

// On the subscription that was cancelled: the currency it is replaced in.
const REPLACED_KEY = 'replaced_for_currency'

// On the one that took over.
const REPLACES_KEY = 'replaces_subscription'
const FROM_KEY = 'currency_switched_from'
const UNTIL_KEY = 'currency_switched_until'
const ALREADY_BILLED_KEY = 'already_billed'
const TRIAL_STARTED_KEY = 'trial_started_at'

// On its items. The new subscription bills nothing before `paid_until`, so Stripe does not know that
// what it carries until then was paid on the old one: a raise would charge it whole a second time.
const PAID_UNTIL_KEY = 'paid_until'
const PAID_CENTS_KEY = 'paid_cents'
const PAID_QUANTITY_KEY = 'paid_quantity'

type WithMetadata = Pick<Stripe.Subscription, 'metadata'>

function isReplacedSubscription(subscription: WithMetadata): boolean {
    return !!subscription.metadata?.[REPLACED_KEY]
}

// The subscription this one took over from.
export function replacedSubscriptionId(subscription: WithMetadata): string | null {
    return subscription.metadata?.[REPLACES_KEY] || null
}

export function isReplacementSubscription(subscription: WithMetadata): boolean {
    return replacedSubscriptionId(subscription) !== null
}

// Whether the subscriber had paid before this subscription opened: its first charge is not a sale.
export function wasAlreadyBilled(subscription: WithMetadata): boolean {
    return subscription.metadata?.[ALREADY_BILLED_KEY] === 'true'
}

export function replacedMetadata(currency: Currency | null): Stripe.MetadataParam {
    return { [REPLACED_KEY]: currency ?? '' }
}

export function withoutReplacedMark(subscription: Stripe.Subscription): Stripe.Subscription {
    const { [REPLACED_KEY]: _mark, ...metadata } = subscription.metadata
    return { ...subscription, metadata }
}

// When the trial really began, in Stripe's seconds: the subscription that took over a running trial
// started later than it.
export function trialStartOf(subscription: Pick<Stripe.Subscription, 'metadata' | 'trial_start'>): number | null {
    const carried = Number(subscription.metadata?.[TRIAL_STARTED_KEY])
    return carried > 0 ? carried : subscription.trial_start
}

// What `replacement` carries over from `subscription`, on top of its own metadata.
export function replacementMetadata(subscription: Stripe.Subscription, currency: Currency, endsAt: number): Stripe.MetadataParam {
    const { [FROM_KEY]: _from, [UNTIL_KEY]: _until, ...metadata } = withoutReplacedMark(subscription).metadata
    const from = pendingSwitchFrom(subscription, new Date()) ?? currencyOf(subscription.currency)
    const trialStart = subscription.status === 'trialing' ? trialStartOf(subscription) : null
    return {
        ...metadata,
        [REPLACES_KEY]: subscription.id,
        ...(from === currency ? {} : { [FROM_KEY]: from, [UNTIL_KEY]: new Date(endsAt * 1000).toISOString() }),
        ...(subscription.status === 'active' ? { [ALREADY_BILLED_KEY]: 'true' } : {}),
        ...(trialStart ? { [TRIAL_STARTED_KEY]: String(trialStart) } : {}),
    }
}

function pendingSwitchFrom(subscription: WithMetadata, now: Date): Currency | null {
    const { [FROM_KEY]: from, [UNTIL_KEY]: until } = subscription.metadata ?? {}
    return from && until && Date.parse(until) > now.getTime() ? currencyOf(from) : null
}

// A change whose first invoice is still to come: the currency of the invoices so far, and the date of
// the first one in the new currency.
export type PendingCurrencyChange = { from: Currency; at: string }

export function pendingCurrencyChange(subscription: WithMetadata, now = new Date()): PendingCurrencyChange | null {
    const from = pendingSwitchFrom(subscription, now)
    return from ? { from, at: subscription.metadata[UNTIL_KEY]! } : null
}

export function paidItemMetadata(until: number, cents: number, quantity: number): Stripe.MetadataParam {
    return { [PAID_UNTIL_KEY]: String(until), [PAID_CENTS_KEY]: String(cents), [PAID_QUANTITY_KEY]: String(quantity) }
}

const PAID_ITEM_CLEARED: Stripe.MetadataParam = { [PAID_UNTIL_KEY]: '', [PAID_CENTS_KEY]: '', [PAID_QUANTITY_KEY]: '' }

function periodStart(until: number, recurring: Stripe.Price.Recurring | null): number {
    const start = new Date(until * 1000)
    const months = (recurring?.interval === 'year' ? 12 : 1) * (recurring?.interval_count ?? 1)
    const day = start.getUTCDate()
    start.setUTCDate(1)
    start.setUTCMonth(start.getUTCMonth() - months)
    const lastDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate()
    start.setUTCDate(Math.min(day, lastDay))
    return start.getTime() / 1000
}

// The part of an item already paid on the subscription it comes from, for the time left on it.
function paidLeftCents(item: Stripe.SubscriptionItem, now: Date): number {
    const until = Number(item.metadata?.[PAID_UNTIL_KEY])
    const cents = Number(item.metadata?.[PAID_CENTS_KEY])
    const quantity = Number(item.metadata?.[PAID_QUANTITY_KEY])
    const left = until - now.getTime() / 1000
    if (!(left > 0) || !(cents > 0) || !(quantity > 0)) return 0
    const kept = Math.min(1, (item.quantity ?? 1) / quantity)
    return Math.round((cents * kept * left) / (until - periodStart(until, item.price.recurring)))
}

export type PaidTime = {
    items: Stripe.SubscriptionUpdateParams.Item[]
    // Taken off the invoice of the change, and off its preview.
    invoiceItems: Pick<Stripe.SubscriptionUpdateParams, 'add_invoice_items'>
    previewItems: Pick<Stripe.InvoiceCreatePreviewParams, 'invoice_items'>
    // Nothing was ever invoiced on this subscription, so Stripe keeps its dates when its interval
    // changes: a year bought now has to be told to start now.
    startsNow: { billing_cycle_anchor?: 'now' }
}

// The items of a change billed now, with what was already paid for them taken off. Each item loses its
// mark in the same update: Stripe knows from then on what is paid, and a change the bank refuses keeps it.
export function withPaidTime(subscription: Stripe.Subscription, items: Stripe.SubscriptionUpdateParams.Item[], now = new Date()): PaidTime {
    const credits: { cents: number; product: string }[] = []
    const cleared = items.map(change => {
        const item = subscription.items.data.find(candidate => candidate.id === change.id)
        const cents = item ? paidLeftCents(item, now) : 0
        if (!item || cents === 0) return change
        credits.push({ cents, product: idOf(item.price.product)! })
        return change.deleted ? change : { ...change, metadata: { ...item.metadata, ...PAID_ITEM_CLEARED } }
    })
    if (credits.length === 0) return { items, invoiceItems: {}, previewItems: {}, startsNow: {} }
    const { currency } = subscription
    return {
        items: cleared,
        invoiceItems: { add_invoice_items: credits.map(({ cents, product }) => ({ price_data: { currency, product, unit_amount: -cents, tax_behavior: 'exclusive' }, quantity: 1 })) },
        previewItems: { invoice_items: credits.map(({ cents }) => ({ amount: -cents, currency, tax_behavior: 'exclusive', tax_code: SAAS_TAX_CODE })) },
        startsNow: { billing_cycle_anchor: 'now' },
    }
}

// The line `withPaidTime` adds: an amount taken off that Stripe does not call a proration.
export function isPaidTimeLine(line: Stripe.InvoiceLineItem): boolean {
    return line.amount < 0 && line.parent?.type === 'invoice_item_details' && !line.parent.invoice_item_details?.proration
}

// Why a subscription cannot change currency right now. Each one is something the new subscription
// could not carry over, or a charge that would be lost with the old one. `prorated`: the changes of the
// month wait for an invoice the old subscription would never draw.
export type CurrencyLock = 'prorated' | 'pastDue' | 'paused' | 'canceling' | 'scheduled' | 'pending' | 'discount' | 'credit' | 'otherSubscription' | 'oldPrice'

// A coupon follows only if it is worth the same afterwards: for good, and either a share of the price
// or an amount written in the new currency too.
function couponFollows(discount: string | Stripe.Discount, currency: Currency): boolean {
    const coupon = typeof discount === 'string' ? null : discount.source?.coupon
    if (!coupon || typeof coupon === 'string' || coupon.duration !== 'forever' || !coupon.valid) return false
    return coupon.percent_off !== null || coupon.currency === currency || !!coupon.currency_options?.[currency]
}

// `discounts.source.coupon.currency_options` and `latest_invoice` must be expanded.
export function currencyLockOf(subscription: Stripe.Subscription, currency: Currency): CurrencyLock | null {
    const invoice = typeof subscription.latest_invoice === 'object' ? subscription.latest_invoice : null
    if (subscription.pause_collection) return 'paused'
    if (subscription.cancel_at_period_end || subscription.cancel_at) return 'canceling'
    if (subscription.status === 'past_due' || subscription.status === 'unpaid') return 'pastDue'
    if (subscription.schedule) return 'scheduled'
    if (subscription.pending_update || invoice?.status === 'open' || invoice?.status === 'draft') return 'pending'
    if ((subscription.discounts ?? []).some(discount => !couponFollows(discount, currency))) return 'discount'
    // Stripe opens nothing on a price it archived, in either currency.
    if (subscription.items.data.some(item => !item.price.active && !isLegacyPlanItemPriceId(item.price.id))) return 'oldPrice'
    return subscription.status === 'active' || subscription.status === 'trialing' ? null : 'pastDue'
}

const REPLACEMENT_WAIT_MS = 10_000
const REPLACEMENT_POLL_MS = 500
const REPLACEMENT_LOST_MS = 10 * 60_000

// Whether the cancellation Stripe tells of is one half of a currency change, whose other half has
// taken over: `held` says if the subscription is still the one being billed. The event often lands
// before the new subscription is written, so it waits for it; a change that died in between leaves
// nothing to pay for, and the cancellation is then a real one.
export async function replacedInAnotherCurrency(subscription: Stripe.Subscription, held: () => Promise<boolean>): Promise<boolean> {
    if (!isReplacedSubscription(subscription)) return false
    for (const deadline = Date.now() + REPLACEMENT_WAIT_MS; ; await sleep(REPLACEMENT_POLL_MS)) {
        if (!(await held())) return true
        if (Date.now() >= deadline) break
    }
    if (Date.now() - (subscription.canceled_at ?? 0) * 1000 > REPLACEMENT_LOST_MS) return false
    throw new Error(`[billing] ${subscription.id} is changing currency and its replacement is not written yet`)
}
