import { BILLING_INTERVALS, WHITE_LABEL_APPS_PACKS, type BillingInterval, type WhiteLabelAppsPack } from '@rerun/contracts'
import type Stripe from 'stripe'

// The subscription of an organization's own apps (RER-1254), yearly or monthly (RER-1720). A second
// subscription on the organization's customer, beside its white label one: told apart by
// `metadata.kind`, never by its price, so it can never be taken for the subscription that holds its
// workspaces.
const APPS_PACK_KIND = 'organization_apps_pack'

const PRICE_ENV: Record<BillingInterval, Record<WhiteLabelAppsPack, string>> = {
    yearly: { mobile: 'STRIPE_PRICE_WHITE_LABEL_APPS_MOBILE', desktop: 'STRIPE_PRICE_WHITE_LABEL_APPS_DESKTOP', pack: 'STRIPE_PRICE_WHITE_LABEL_APPS_PACK' },
    monthly: { mobile: 'STRIPE_PRICE_WHITE_LABEL_APPS_MOBILE_MONTHLY', desktop: 'STRIPE_PRICE_WHITE_LABEL_APPS_DESKTOP_MONTHLY', pack: 'STRIPE_PRICE_WHITE_LABEL_APPS_PACK_MONTHLY' },
}

// One-time prices, billed with the first invoice of a monthly pack.
const SETUP_PRICE_ENV: Record<WhiteLabelAppsPack, string> = { mobile: 'STRIPE_PRICE_WHITE_LABEL_APPS_MOBILE_SETUP', desktop: 'STRIPE_PRICE_WHITE_LABEL_APPS_DESKTOP_SETUP', pack: 'STRIPE_PRICE_WHITE_LABEL_APPS_PACK_SETUP' }

function priceIdOf(envVar: string): string {
    const id = process.env[envVar]
    if (!id) throw new Error(`No Stripe price configured for the apps pack (set ${envVar})`)
    return id
}

// The prices written by cloud/packages/cloud/scripts/setup-billing-prices.ts.
export function appsPackPriceId(pack: WhiteLabelAppsPack, interval: BillingInterval): string {
    return priceIdOf(PRICE_ENV[interval][pack])
}

export function appsPackSetupPriceId(pack: WhiteLabelAppsPack): string {
    return priceIdOf(SETUP_PRICE_ENV[pack])
}

export function isAppsPack(value: unknown): value is WhiteLabelAppsPack {
    return typeof value === 'string' && (WHITE_LABEL_APPS_PACKS as readonly string[]).includes(value)
}

export function isBillingInterval(value: unknown): value is BillingInterval {
    return typeof value === 'string' && (BILLING_INTERVALS as readonly string[]).includes(value)
}

export type AppsPackMetadata = { organizationId: string; pack: WhiteLabelAppsPack; interval: BillingInterval; userId: string }

export function appsPackMetadata(meta: AppsPackMetadata): Stripe.MetadataParam {
    return { kind: APPS_PACK_KIND, organization_id: meta.organizationId, pack: meta.pack, interval: meta.interval, user_id: meta.userId }
}

// A pack bought before the monthly one existed carries no interval: it is yearly.
export function readAppsPackMetadata(metadata: Stripe.Metadata | null | undefined): AppsPackMetadata | null {
    if (metadata?.kind !== APPS_PACK_KIND || !metadata.organization_id || !isAppsPack(metadata.pack)) return null
    const interval = isBillingInterval(metadata.interval) ? metadata.interval : 'yearly'
    return { organizationId: metadata.organization_id, pack: metadata.pack, interval, userId: metadata.user_id ?? '' }
}

export function isAppsPackSubscription(subscription: Pick<Stripe.Subscription, 'metadata'>): boolean {
    return subscription.metadata?.kind === APPS_PACK_KIND
}

export function isAppsPackCheckoutSession(session: Pick<Stripe.Checkout.Session, 'metadata'>): boolean {
    return session.metadata?.kind === APPS_PACK_KIND
}
