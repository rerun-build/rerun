import Stripe from 'stripe'
import { COWORKER_APP_SLUGS, type CoworkerAppSlug } from '@/lib/apps/types'
import { ADDON_KEYS, BILLING_INTERVALS, INCLUDED_MACHINE_SIZE, PAID_MACHINE_SIZES, PLAN_CURRENCY, ZERO_QUANTITIES, basePriceCents, compareMachineSizes, currencyOf, legacyBasePriceCents, type AddonKey, type AddonQuantities, type BillingInterval, type MachineSize, type PaidMachineSize } from './plans'

// A deployment that sells nothing has no key. The client still builds, so the routes that import it
// load (Next evaluates them at build time), and a call it should never make fails on authentication.
const UNSET_KEY = 'sk_unset'

// Server-only Stripe client. Never import this from a 'use client' module.
export const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || UNSET_KEY)

type PlanPriceKey = 'base' | AddonKey

// Price ids read from env (see cloud/packages/cloud/scripts/setup-billing-prices.ts, which creates the
// products/prices and prints these values). The prices carry metadata in Stripe; the
// env mapping keeps the lookup cheap and avoids a round-trip on every checkout.
const PRICE_ENV_NAMES: Record<BillingInterval, Record<PlanPriceKey, string>> = {
    monthly: { base: 'STRIPE_PRICE_BASE', linkedin_slot: 'STRIPE_PRICE_LINKEDIN_SLOT', whatsapp_slot: 'STRIPE_PRICE_WHATSAPP_SLOT', storage_pack: 'STRIPE_PRICE_STORAGE_PACK' },
    yearly: {
        base: 'STRIPE_PRICE_BASE_YEARLY',
        linkedin_slot: 'STRIPE_PRICE_LINKEDIN_SLOT_YEARLY',
        whatsapp_slot: 'STRIPE_PRICE_WHATSAPP_SLOT_YEARLY',
        storage_pack: 'STRIPE_PRICE_STORAGE_PACK_YEARLY',
    },
}

// One price per size above the included one: the machine is a single item of the subscription, whose
// price is swapped when the size changes.
const MACHINE_PRICE_ENV_NAMES: Record<BillingInterval, Record<PaidMachineSize, string>> = {
    monthly: { medium: 'STRIPE_PRICE_MACHINE_MEDIUM', large: 'STRIPE_PRICE_MACHINE_LARGE' },
    yearly: { medium: 'STRIPE_PRICE_MACHINE_MEDIUM_YEARLY', large: 'STRIPE_PRICE_MACHINE_LARGE_YEARLY' },
}

// Read on every call rather than captured at import, so a test can stub one variable.
function configuredPriceId(key: PlanPriceKey, interval: BillingInterval): string | undefined {
    return process.env[PRICE_ENV_NAMES[interval][key]] || undefined
}

// The base prices the plan sold at before the current one, comma-separated: $24 until September
// 2026, then $49 a month or $468 a year until the price test settled on $29 in November 2026. Nobody
// new is put on them, but the workspaces subscribed back then keep theirs and still get the plan.
function legacyBasePriceIds(): string[] {
    return (process.env.STRIPE_PRICE_BASE_LEGACY ?? '')
        .split(',')
        .map(id => id.trim())
        .filter(Boolean)
}

function configuredMachinePriceId(size: PaidMachineSize, interval: BillingInterval): string | undefined {
    return process.env[MACHINE_PRICE_ENV_NAMES[interval][size]] || undefined
}

function requirePriceId(key: PlanPriceKey, interval: BillingInterval): string {
    const id = configuredPriceId(key, interval)
    if (!id) throw new Error(`No Stripe price configured for "${key}" billed ${interval} (set ${PRICE_ENV_NAMES[interval][key]})`)
    return id
}

export function basePriceId(interval: BillingInterval = 'monthly'): string {
    return requirePriceId('base', interval)
}

export function priceIdForAddon(key: AddonKey, interval: BillingInterval = 'monthly'): string {
    return requirePriceId(key, interval)
}

export function machinePriceId(size: PaidMachineSize, interval: BillingInterval = 'monthly'): string {
    const id = configuredMachinePriceId(size, interval)
    if (!id) throw new Error(`No Stripe price configured for the ${size} machine billed ${interval} (set ${MACHINE_PRICE_ENV_NAMES[interval][size]})`)
    return id
}

export function machineSizeForPriceId(priceId?: string | null): PaidMachineSize | undefined {
    if (!priceId) return undefined
    return PAID_MACHINE_SIZES.find(size => BILLING_INTERVALS.some(interval => configuredMachinePriceId(size, interval) === priceId))
}

// The machine item of a subscription and the size it pays for: none means the included size. A
// subscription never carries two, but if one did, the larger is what it pays for.
export function machineOfItems(items: Stripe.SubscriptionItem[]): { size: MachineSize; item: Stripe.SubscriptionItem | null } {
    let found: { size: MachineSize; item: Stripe.SubscriptionItem | null } = { size: INCLUDED_MACHINE_SIZE, item: null }
    for (const item of items) {
        const size = machineSizeForPriceId(item.price?.id)
        if (size && compareMachineSizes(size, found.size) > 0) found = { size, item }
    }
    return found
}

export function addonForPriceId(priceId?: string | null): AddonKey | undefined {
    if (!priceId) return undefined
    return ADDON_KEYS.find(key => BILLING_INTERVALS.some(interval => configuredPriceId(key, interval) === priceId))
}

// The seat add-on is no longer sold: a paid plan has unlimited seats. Subscriptions from before
// still carry its item until it is removed, and it must keep reading as part of the plan meanwhile,
// or a subscription holding it would be routed to the marketplace.
function isLegacySeatPriceId(priceId?: string | null): boolean {
    return !!priceId && priceId === process.env.STRIPE_PRICE_SEAT
}

// The agent pack is no longer sold either: a paid plan runs as many coworkers as it builds. Same
// reasoning as the seat: until its item is removed, it still belongs to the plan.
const LEGACY_AGENT_PACK_ENV_NAMES = ['STRIPE_PRICE_AGENT_PACK', 'STRIPE_PRICE_AGENT_PACK_YEARLY'] as const

export function isLegacyAgentPackPriceId(priceId?: string | null): boolean {
    return !!priceId && LEGACY_AGENT_PACK_ENV_NAMES.some(name => process.env[name] === priceId)
}

// The credit pack is bought once now, outside the plan. A subscription that still carries its monthly
// item before scripts/convert-recurring-credit-packs.ts has run keeps reading as a plan, and the
// item adds nothing to the monthly credit any more.
const LEGACY_CREDIT_PACK_ENV_NAMES = ['STRIPE_PRICE_CREDIT_PACK', 'STRIPE_PRICE_CREDIT_PACK_YEARLY'] as const

export function isLegacyCreditPackPriceId(priceId?: string | null): boolean {
    return !!priceId && LEGACY_CREDIT_PACK_ENV_NAMES.some(name => process.env[name] === priceId)
}

// Slack and Telegram come with every plan now. A subscription that still carries one of their slots
// keeps reading as a plan until the item is removed, and its past invoices still name the app. Teams was
// never sold by the slot.
const LEGACY_APP_SLOT_ENV_NAMES: Record<CoworkerAppSlug, readonly string[]> = {
    slack: ['STRIPE_PRICE_SLACK_SLOT', 'STRIPE_PRICE_SLACK_SLOT_YEARLY'],
    teams: [],
    telegram: ['STRIPE_PRICE_TELEGRAM_SLOT', 'STRIPE_PRICE_TELEGRAM_SLOT_YEARLY'],
}

export function legacySlotAppForPriceId(priceId?: string | null): CoworkerAppSlug | undefined {
    if (!priceId) return undefined
    return COWORKER_APP_SLUGS.find(slug => LEGACY_APP_SLOT_ENV_NAMES[slug].some(name => process.env[name] === priceId))
}

// An item the plan no longer sells, deleted by any change made to the plan.
export function isLegacyPlanItemPriceId(priceId?: string | null): boolean {
    return isLegacySeatPriceId(priceId) || isLegacyAgentPackPriceId(priceId) || isLegacyCreditPackPriceId(priceId) || !!legacySlotAppForPriceId(priceId)
}

// The base plan's price. Read straight from the env rather than through basePriceId(): asking
// "is this the base item?" must not throw when the variable is missing.
export function isBasePriceId(priceId?: string | null): boolean {
    if (!priceId) return false
    return isLegacyBasePriceId(priceId) || BILLING_INTERVALS.some(interval => configuredPriceId('base', interval) === priceId)
}

export function isLegacyBasePriceId(priceId?: string | null): boolean {
    return !!priceId && legacyBasePriceIds().includes(priceId)
}

export function isYearlyBasePriceId(priceId?: string | null): boolean {
    return !!priceId && configuredPriceId('base', 'yearly') === priceId
}

// Read off the base item: every item of a subscription bills on the same interval. A legacy price
// says its own interval.
export function intervalOfItems(items: Stripe.SubscriptionItem[]): BillingInterval {
    const base = items.find(item => isBasePriceId(item.price?.id))
    if (isYearlyBasePriceId(base?.price?.id)) return 'yearly'
    return base?.price?.recurring?.interval === 'year' ? 'yearly' : 'monthly'
}

type BilledPlan = Pick<Stripe.Subscription, 'items' | 'currency'>

// What a workspace still on a legacy base price saves on every invoice against the list price, so
// the figures derived from the plan table can be brought back to what it is actually billed. Below
// zero for a legacy price above the list price: a workspace still on $49 is billed $20 more.
//
// A price object says its amount in dollars whatever the subscription bills in, hence the table.
export function legacyBaseDiscountCents({ items, currency: billed }: BilledPlan): number {
    const price = items.data.find(item => isBasePriceId(item.price?.id))?.price
    if (!price || !isLegacyBasePriceId(price.id) || price.currency !== PLAN_CURRENCY || price.unit_amount == null) return 0
    const currency = currencyOf(billed)
    const legacyCents = legacyBasePriceCents(price.unit_amount, currency)
    return legacyCents === null ? 0 : basePriceCents(intervalOfItems(items.data), currency) - legacyCents
}

// What the base item alone bills on every invoice, a legacy price included.
export function baseItemCents(subscription: BilledPlan): number {
    return basePriceCents(intervalOfItems(subscription.items.data), currencyOf(subscription.currency)) - legacyBaseDiscountCents(subscription)
}

// A price belonging to the Rerun plan subscription: the base plan, one of its add-ons or the size of
// its machine. Anything else on the customer is a marketplace template purchase.
export function isPlanPriceId(priceId?: string | null): boolean {
    if (!priceId) return false
    return isBasePriceId(priceId) || !!addonForPriceId(priceId) || !!machineSizeForPriceId(priceId) || isLegacyPlanItemPriceId(priceId)
}

// The one-time price of a credit pack, bought on its own and never renewed.
export function creditPackOncePriceId(): string {
    const id = process.env.STRIPE_PRICE_CREDIT_ONCE
    if (!id) throw new Error('No Stripe price configured for a one-time credit pack (set STRIPE_PRICE_CREDIT_ONCE)')
    return id
}

export function lifetimePriceId(): string {
    const id = process.env.STRIPE_PRICE_LIFETIME
    if (!id) throw new Error('No Stripe price configured for the lifetime deal (set STRIPE_PRICE_LIFETIME)')
    return id
}

// A subscription in any of these is still being billed.
const LIVE_SUBSCRIPTION_STATUSES = new Set<Stripe.Subscription.Status>(['active', 'trialing', 'past_due', 'unpaid'])

export function isLiveSubscription(status: Stripe.Subscription.Status): boolean {
    return LIVE_SUBSCRIPTION_STATUSES.has(status)
}

export function idOf(value: string | { id: string } | null | undefined): string | null {
    if (!value) return null
    return typeof value === 'string' ? value : value.id
}

// The invoice's subscription moved under `parent.subscription_details` in recent API versions;
// older events still carry the legacy top-level field, which the typings no longer declare.
export function subscriptionIdOfInvoice(invoice: Stripe.Invoice): string | null {
    const fromParent = idOf(invoice.parent?.subscription_details?.subscription)
    if (fromParent) return fromParent
    return idOf((invoice as unknown as { subscription?: string | { id: string } | null }).subscription)
}

// Every step of one webhook event gets the same invoice object, so keying on it reads the
// subscription from Stripe once per event. A failed read is forgotten, so the next step asks again.
const subscriptionReads = new WeakMap<Stripe.Invoice, Promise<Stripe.Subscription | null>>()

export function subscriptionOfInvoice(invoice: Stripe.Invoice): Promise<Stripe.Subscription | null> {
    const cached = subscriptionReads.get(invoice)
    if (cached) return cached

    const subscriptionId = subscriptionIdOfInvoice(invoice)
    const read: Promise<Stripe.Subscription | null> = subscriptionId ? stripe.subscriptions.retrieve(subscriptionId) : Promise.resolve(null)
    subscriptionReads.set(invoice, read)
    read.catch(() => subscriptionReads.delete(invoice))
    return read
}

// Read the plan state off a subscription's items: whether the base plan is present, and
// each add-on's quantity. A legacy item (a seat, an agent pack, a Slack slot) counts for nothing: none is sold.
export function quantitiesFromItems(items: Stripe.SubscriptionItem[]): { hasBase: boolean; quantities: AddonQuantities } {
    let hasBase = false
    const quantities: AddonQuantities = { ...ZERO_QUANTITIES }

    for (const item of items) {
        const priceId = item.price?.id
        if (isBasePriceId(priceId)) {
            hasBase = true
            continue
        }
        const addon = addonForPriceId(priceId)
        if (addon) quantities[addon] += item.quantity ?? 0
    }

    return { hasBase, quantities }
}

// Every page of a list Stripe answers by the hundred.
export async function everyItem<T>(list: AsyncIterable<T>): Promise<T[]> {
    const items: T[] = []
    for await (const item of list) items.push(item)
    return items
}
