import { WHITE_LABEL_APPS_PACKS, type WhiteLabelAppsPack } from '@rerun/contracts'
import type Stripe from 'stripe'

// The yearly subscription of an organization's own apps (RER-1254). A second subscription on the
// organization's customer, beside its white label one: told apart by `metadata.kind`, never by its price,
// so it can never be taken for the subscription that holds its workspaces.
const APPS_PACK_KIND = 'organization_apps_pack'

const PRICE_ENV: Record<WhiteLabelAppsPack, string> = { mobile: 'STRIPE_PRICE_WHITE_LABEL_APPS_MOBILE', desktop: 'STRIPE_PRICE_WHITE_LABEL_APPS_DESKTOP', pack: 'STRIPE_PRICE_WHITE_LABEL_APPS_PACK' }

// The yearly prices written by cloud/packages/cloud/scripts/setup-billing-prices.ts.
export function appsPackPriceId(pack: WhiteLabelAppsPack): string {
    const id = process.env[PRICE_ENV[pack]]
    if (!id) throw new Error(`No Stripe price configured for the apps pack (set ${PRICE_ENV[pack]})`)
    return id
}

export function isAppsPack(value: unknown): value is WhiteLabelAppsPack {
    return typeof value === 'string' && (WHITE_LABEL_APPS_PACKS as readonly string[]).includes(value)
}

export type AppsPackMetadata = { organizationId: string; pack: WhiteLabelAppsPack; userId: string }

export function appsPackMetadata(meta: AppsPackMetadata): Stripe.MetadataParam {
    return { kind: APPS_PACK_KIND, organization_id: meta.organizationId, pack: meta.pack, user_id: meta.userId }
}

export function readAppsPackMetadata(metadata: Stripe.Metadata | null | undefined): AppsPackMetadata | null {
    if (metadata?.kind !== APPS_PACK_KIND || !metadata.organization_id || !isAppsPack(metadata.pack)) return null
    return { organizationId: metadata.organization_id, pack: metadata.pack, userId: metadata.user_id ?? '' }
}

export function isAppsPackSubscription(subscription: Pick<Stripe.Subscription, 'metadata'>): boolean {
    return subscription.metadata?.kind === APPS_PACK_KIND
}

export function isAppsPackCheckoutSession(session: Pick<Stripe.Checkout.Session, 'metadata'>): boolean {
    return session.metadata?.kind === APPS_PACK_KIND
}
