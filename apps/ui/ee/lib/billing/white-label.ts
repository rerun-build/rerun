import { DAY_MS, isSelfServeWorkspaceCount, normalizeHex, WHITE_LABEL_DELETION_NOTICE_DAYS, WHITE_LABEL_RETENTION_DAYS, WHITE_LABEL_TRIAL_RETENTION_DAYS } from '@rerun/contracts'
import type Stripe from 'stripe'

// What Stripe carries for an organization billed on its own: the subscription whose quantity is how
// many workspaces it may hold. It is told apart from a workspace's plan by `metadata.kind`, which every
// webhook branch reads before anything else.
const ORGANIZATION_SUBSCRIPTION_KIND = 'organization_subscription'

const PRICE_ENV = 'STRIPE_PRICE_WHITE_LABEL_MONTHLY'

// The volume-tiered monthly price written by cloud/packages/cloud/scripts/setup-billing-prices.ts.
export function whiteLabelPriceId(): string {
    const id = process.env[PRICE_ENV]
    if (!id) throw new Error(`No Stripe price configured for the white label (set ${PRICE_ENV})`)
    return id
}

// The configured price, or an older one an agency kept once a new grid was minted: the script writes
// this metadata on every white label price it creates.
function isWhiteLabelPrice(price: Pick<Stripe.Price, 'id' | 'metadata'> | null | undefined): boolean {
    if (!price) return false
    if (price.id === process.env[PRICE_ENV]) return true
    return price.metadata?.rerun === 'plan' && price.metadata?.key === 'white_label'
}

// The kind is written on the subscription by the checkout; the price is the fallback for one opened by
// hand in the dashboard.
export function isOrganizationSubscription(subscription: Pick<Stripe.Subscription, 'metadata' | 'items'>): boolean {
    if (subscription.metadata?.kind === ORGANIZATION_SUBSCRIPTION_KIND) return true
    return (subscription.items?.data ?? []).some(item => isWhiteLabelPrice(item.price))
}

export function isOrganizationCheckoutSession(session: Pick<Stripe.Checkout.Session, 'metadata'>): boolean {
    return session.metadata?.kind === ORGANIZATION_SUBSCRIPTION_KIND
}

// The items of the WhatsApp Pro and LinkedIn Pro slots an organization gives its workspaces, told
// apart from its seats by their metadata (organization-pro-apps.service).
export const PRO_APP_ITEM_KIND = 'organization_pro_app'

// The items of the Medium and Large machines it runs its workspaces on (organization-machines.service).
export const MACHINE_ITEM_KIND = 'organization_machine'

const ADD_ON_ITEM_KINDS: readonly string[] = [PRO_APP_ITEM_KIND, MACHINE_ITEM_KIND]

// How many workspaces the subscription pays for: its white label item. A subscription opened by hand
// with another price counts its first item that is not an add-on.
export function seatsOfSubscription(subscription: Pick<Stripe.Subscription, 'items'>): number {
    return seatItemOf(subscription)?.quantity ?? 0
}

export function seatItemOf(subscription: Pick<Stripe.Subscription, 'items'>): Stripe.SubscriptionItem | null {
    const items = subscription.items?.data ?? []
    return items.find(candidate => isWhiteLabelPrice(candidate.price)) ?? items.find(candidate => !ADD_ON_ITEM_KINDS.includes(candidate.metadata?.kind ?? '')) ?? null
}

// A new organization, or the renewal of one whose subscription ended (`organizationId`). `color` and
// `iconUrl`: the look a new organization was given before its payment, opened with it.
export type OrganizationCheckoutMetadata = {
    userId: string
    name: string
    slug: string
    workspaces: number
    termsVersion: string
    locale: string | null
    organizationId: string | null
    // Starts the plan of an organization already open, against the renewal of one that ended.
    starts: boolean
    color: string | null
    iconUrl: string | null
}

export function organizationCheckoutMetadata(meta: OrganizationCheckoutMetadata): Stripe.MetadataParam {
    return {
        kind: ORGANIZATION_SUBSCRIPTION_KIND,
        user_id: meta.userId,
        name: meta.name,
        slug: meta.slug,
        workspaces: String(meta.workspaces),
        terms_version: meta.termsVersion,
        ...(meta.locale ? { locale: meta.locale } : {}),
        ...(meta.organizationId ? { organization_id: meta.organizationId } : {}),
        ...(meta.starts ? { starts: 'true' } : {}),
        ...(meta.color ? { color: meta.color } : {}),
        ...(meta.iconUrl ? { icon_url: meta.iconUrl } : {}),
    }
}

export function readOrganizationCheckoutMetadata(metadata: Stripe.Metadata | null | undefined): OrganizationCheckoutMetadata | null {
    if (metadata?.kind !== ORGANIZATION_SUBSCRIPTION_KIND) return null
    const workspaces = Number(metadata.workspaces)
    if (!metadata.user_id || !metadata.name || !metadata.slug || !metadata.terms_version || !isSelfServeWorkspaceCount(workspaces)) return null
    return {
        userId: metadata.user_id,
        name: metadata.name,
        slug: metadata.slug,
        workspaces,
        termsVersion: metadata.terms_version,
        locale: metadata.locale ?? null,
        organizationId: metadata.organization_id ?? null,
        starts: !!metadata.organization_id && metadata.starts === 'true',
        color: normalizeHex(metadata.color),
        iconUrl: metadata.icon_url || null,
    }
}

// A subscription that no longer pays for anything: Stripe gave up on its invoices, or it was cancelled.
export const ENDED_SUBSCRIPTION_STATUSES: readonly string[] = ['canceled', 'unpaid', 'incomplete_expired']

// Stripe's word for a subscription, as the console groups it. An organization Rerun suspended by hand
// while it pays is not `ended`: that one is said by the console's own suspension notice. A trial
// cancelled before its end is `canceling`: it ends on that day without being billed. `notStarted`: opened
// without a card, its trial starts with its first client. `paymentDue`: the first payment after the trial
// was refused, its clients are stopped and paying that invoice brings them back.
export type OrganizationBillingStatus = 'notStarted' | 'trialing' | 'active' | 'paymentDue' | 'past_due' | 'canceling' | 'ended'

type BillingStatusRow = {
    stripe_subscription_id: string | null
    subscription_status: string | null
    cancel_at: string | null
    ended_at: string | null
    trial_ends_at: string | null
    trial_converted_at: string | null
}

export function organizationBillingStatus(row: BillingStatusRow): OrganizationBillingStatus {
    if (ENDED_SUBSCRIPTION_STATUSES.includes(row.subscription_status ?? '')) return 'ended'
    const unpaid = row.subscription_status === 'past_due' || row.subscription_status === 'incomplete'
    if (unpaid && isUnpaidTrial(row)) return 'paymentDue'
    if (row.ended_at) return 'ended'
    if (!row.stripe_subscription_id) return 'notStarted'
    if (unpaid) return 'past_due'
    if (row.cancel_at) return 'canceling'
    if (row.subscription_status === 'trialing') return 'trialing'
    return 'active'
}

// Opened at sign-up, before any card: it holds no client, no credit and no add-on until its trial starts.
export function isPlanNotStarted(row: BillingStatusRow & { billing: string }): boolean {
    return row.billing === 'stripe' && organizationBillingStatus(row) === 'notStarted'
}

// An organization that ended its trial without ever paying an invoice.
export function isUnpaidTrial({ trial_ends_at, trial_converted_at }: { trial_ends_at: string | null; trial_converted_at: string | null }): boolean {
    return !!trial_ends_at && !trial_converted_at
}

export function retentionDaysOf(organization: { trial_ends_at: string | null; trial_converted_at: string | null }): number {
    return isUnpaidTrial(organization) ? WHITE_LABEL_TRIAL_RETENTION_DAYS : WHITE_LABEL_RETENTION_DAYS
}

// Suspended by Rerun's team, not by the end of its subscription: no payment lifts that. A suspended
// organization that does not say who did it was suspended by hand.
export function isHeldByRerun({ status, suspended_by }: { status: string; suspended_by: string | null }): boolean {
    return status !== 'active' && suspended_by !== 'billing'
}

// When an organization whose subscription ended is deleted: 90 days after the end (30 for a trial
// never paid), and never sooner than 14 days after its owners were told.
export function deletionDayOf(endedAt: string, noticedAt: string | null, retentionDays: number): Date {
    const retainedUntil = Date.parse(endedAt) + retentionDays * DAY_MS
    const noticedUntil = noticedAt ? Date.parse(noticedAt) + WHITE_LABEL_DELETION_NOTICE_DAYS * DAY_MS : 0
    return new Date(Math.max(retainedUntil, noticedUntil))
}
