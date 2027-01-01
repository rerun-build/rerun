import { BASE_PLAN_SLUG, INCLUDED_MACHINE_SIZE, PLAN_CURRENCY, ZERO_QUANTITIES, currencyOf, perMonthCents } from '@/ee/lib/billing/plans'
import { ACTION_LINK_SOURCE, type ActionLink } from '@/ee/lib/billing/action-link'
import { trialStartOf } from '@/ee/lib/billing/currency-change'
import { storePlanInterval } from '@/ee/lib/billing/store/catalog'
import type { StoreSubscriptionState } from '@/ee/lib/billing/store/subscription-state'
import { CANCEL_COMEBACK_METADATA_KEY, CANCEL_REASON_CHECK_METADATA_KEY } from '@/ee/lib/billing/cancel-flow'
import { isTemplateSubscription, stripeTimestampIso } from '@/ee/lib/billing/marketplace'
import { readOrganizationCheckoutMetadata, seatsOfSubscription, type OrganizationCheckoutMetadata } from '@/ee/lib/billing/white-label'
import { intervalOfItems, legacyBaseDiscountCents, machineOfItems, quantitiesFromItems, subscriptionOfInvoice } from '@/ee/lib/billing/stripe'
import { resolveWorkspaceMemberEmail, resolveWorkspaceOwner, type WorkspaceOwner } from '@/app/api/_services/workspace-owner.service'
import { captureServer, deterministicUuid } from '@rerun/analytics/server'
import type { BillingPeriod, SubscriptionLifecycleProps } from '@rerun/analytics'
import { foremanClientSchema, type ForemanClient } from '@rerun/contracts'
import type Stripe from 'stripe'
import { accountEmail } from '@/lib/auth/account-email'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectCount, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { PLAN_LIMIT_REASON } from '@/lib/board/types'
import { findWorkspaceId } from './billing'

// PostHog reporters for the Stripe subscription lifecycle. Everything here is best effort: a
// capture failure must never 500 the webhook into a Stripe retry loop, so every reporter swallows
// and logs. Idempotency is layered: the stripe_events claim table, the previous-status transition
// guard, and a deterministic uuid per (event, object) that makes PostHog dedupe whatever slips.

export { resolveWorkspaceMemberEmail, resolveWorkspaceOwner }

function trialOrigin(origin: string | undefined): ForemanClient {
    return foremanClientSchema.catch('web').parse(origin)
}

function lifecycleProps(subscription: Stripe.Subscription, workspaceId: number, owner: WorkspaceOwner): SubscriptionLifecycleProps {
    const items = subscription.items?.data ?? []
    const { quantities } = quantitiesFromItems(items)
    // From the plan table rather than the items: an item's `unit_amount` is the price's default
    // amount, which says nothing about what a subscription minted in another currency is billed.
    // Only a legacy base price, checked on its currency, is taken off it.
    const interval = intervalOfItems(items)
    const mrr = (perMonthCents(quantities, interval, machineOfItems(items).size, currencyOf(subscription.currency)) - legacyBaseDiscountCents(subscription) / (interval === 'yearly' ? 12 : 1)) / 100
    const billing_period: BillingPeriod = interval === 'yearly' ? 'annual' : 'monthly'
    return {
        plan: BASE_PLAN_SLUG,
        workspace_id: workspaceId,
        user_id: owner.userId,
        billing_provider: 'stripe',
        stripe_customer_id: typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id,
        stripe_subscription_id: subscription.id,
        addons: quantities,
        mrr,
        currency: subscription.currency,
        billing_period,
        trial_start: stripeTimestampIso(trialStartOf(subscription)) ?? undefined,
        trial_end: stripeTimestampIso(subscription.trial_end) ?? undefined,
    }
}

// Statuses that mean the workspace already had a live subscription before this sync. past_due and
// unpaid count: a recovered payment is not a new start, and a trial cannot begin from them.
const LIVE_STATUSES = new Set(['active', 'trialing', 'past_due', 'unpaid'])

// What the trial ran as it turns into the plan. Read before wakePlanLimitedAgents switches the
// capped coworkers back on, which applySubscriptionToWorkspace does right after this report.
async function trialCoworkerCounts(workspaceId: number): Promise<{ active_coworkers?: number; switched_off_coworkers?: number }> {
    const supabase = createServiceRoleClient()
    const [active, switchedOff] = await Promise.all([
        selectCount(supabase, 'agents', { workspace_id: workspaceId, kind: 'coworker', disabled_at: { isNull: true } }),
        selectCount(supabase, 'agents', { workspace_id: workspaceId, kind: 'coworker', disabled_reason: PLAN_LIMIT_REASON }),
    ])
    const error = active.error ?? switchedOff.error
    if (error) console.error('[billing analytics] could not count the coworkers of the trial', error)
    return { active_coworkers: active.data ?? undefined, switched_off_coworkers: switchedOff.data ?? undefined }
}

// Routes the status transition observed by applySubscriptionToWorkspace to its lifecycle event.
// `previousStatus` is the workspace row as it stood before this sync, so a Stripe retry that gets
// past the idempotency claim finds the transition already consumed.
export async function reportSubscriptionTransition(subscription: Stripe.Subscription, workspaceId: number, previousStatus: string | null): Promise<void> {
    try {
        const wasLive = LIVE_STATUSES.has(previousStatus ?? '')
        const event =
            !wasLive && subscription.status === 'trialing'
                ? ('trial_started' as const)
                : !wasLive && subscription.status === 'active'
                  ? ('subscription_started' as const)
                  : previousStatus === 'trialing' && subscription.status === 'active'
                    ? ('trial_ended' as const)
                    : null
        if (!event) return

        const owner = await resolveWorkspaceOwner(workspaceId)
        if (!owner) return

        const props = lifecycleProps(subscription, workspaceId, owner)
        const uuid = deterministicUuid(`${event}:${subscription.id}`)
        if (event === 'trial_started') await captureServer(owner.email, event, { ...props, trial_type: subscription.trial_settings?.end_behavior?.missing_payment_method === 'cancel' ? 'no_card_5d' : 'card_required_5d', origin: trialOrigin(subscription.metadata?.origin), ...(subscription.metadata?.source === ACTION_LINK_SOURCE && { source: ACTION_LINK_SOURCE }) }, { uuid })
        else if (event === 'trial_ended') await captureServer(owner.email, event, { ...props, ...(await trialCoworkerCounts(workspaceId)) }, { uuid })
        else await captureServer(owner.email, event, props, { uuid })
    } catch (err) {
        console.error('[billing analytics] subscription transition capture failed', err)
    }
}

// Told under the person the link was written to, who may not be the owner `trial_started` is told under.
export async function reportActionLinkUsed(link: ActionLink, clickedAt: Date, sequence?: string): Promise<void> {
    try {
        const email = await accountEmail(createServiceRoleClient(), link.userId)
        if (!email) return
        await captureServer(email, 'action_link_used', { workspace_id: link.workspaceId, action: link.action, ...(sequence && { sequence }) }, { timestamp: clickedAt })
    } catch (err) {
        console.error('[billing analytics] action link capture failed', err)
    }
}

// Reported from the first real charge, never from the status: Stripe moves a trial to `active`
// before it attempts the card, so a declined card would count as a conversion. A subscription
// taken without a trial already reported `subscription_started`.
export async function reportTrialConverted(subscription: Stripe.Subscription, workspaceId: number): Promise<void> {
    try {
        if (!subscription.trial_end) return
        const owner = await resolveWorkspaceOwner(workspaceId)
        if (!owner) return
        await captureServer(owner.email, 'trial_converted', lifecycleProps(subscription, workspaceId, owner), {
            uuid: deterministicUuid(`trial_converted:${subscription.id}`),
        })
    } catch (err) {
        console.error('[billing analytics] trial conversion capture failed', err)
    }
}

// What the customer answered in the cancel flow (the portal's survey before it). `reason` only says who ended the
// subscription (a request, a failed payment, a dispute); `comment` is what they wrote, and
// `feedback` the reason a model filed it under (the one they picked, before 9 Oct 2026).
function cancellationFeedbackProps(subscription: Stripe.Subscription) {
    return {
        cancellation_reason: subscription.cancellation_details?.reason ?? undefined,
        cancellation_feedback: subscription.cancellation_details?.feedback ?? undefined,
        cancellation_comment: subscription.cancellation_details?.comment ?? undefined,
    }
}

// A cancel arrives as `customer.subscription.updated` with cancel_at_period_end flipping to
// true; the caller detects the flip off the event's previous_attributes. The uuid is keyed on the
// Stripe event id, not the subscription: cancel → uncancel → cancel again must count twice.
export async function reportSubscriptionCancelRequested(subscription: Stripe.Subscription, eventId: string): Promise<void> {
    try {
        if (isTemplateSubscription(subscription)) return
        const workspaceId = await findWorkspaceId(subscription)
        if (!workspaceId) return
        const owner = await resolveWorkspaceOwner(workspaceId)
        if (!owner) return
        await captureServer(
            owner.email,
            'subscription_cancel_requested',
            {
                ...lifecycleProps(subscription, workspaceId, owner),
                ...cancellationFeedbackProps(subscription),
                cancel_at: stripeTimestampIso(subscription.cancel_at) ?? undefined,
                cancel_comeback: subscription.metadata?.[CANCEL_COMEBACK_METADATA_KEY] || undefined,
                cancel_reason_check: subscription.metadata?.[CANCEL_REASON_CHECK_METADATA_KEY] || undefined,
            },
            { uuid: deterministicUuid(`subscription_cancel_requested:${eventId}`) },
        )
    } catch (err) {
        console.error('[billing analytics] cancel request capture failed', err)
    }
}

export async function reportSubscriptionCancelled(subscription: Stripe.Subscription, workspaceId: number): Promise<void> {
    try {
        const owner = await resolveWorkspaceOwner(workspaceId)
        if (!owner) return
        await captureServer(
            owner.email,
            'subscription_cancelled',
            { ...lifecycleProps(subscription, workspaceId, owner), ...cancellationFeedbackProps(subscription) },
            { uuid: deterministicUuid(`subscription_cancelled:${subscription.id}`) },
        )
    } catch (err) {
        console.error('[billing analytics] cancellation capture failed', err)
    }
}

export async function reportTrialPaymentFailed(subscription: Stripe.Subscription, workspaceId: number, invoice: Stripe.Invoice): Promise<void> {
    try {
        const owner = await resolveWorkspaceOwner(workspaceId)
        if (!owner) return
        await captureServer(
            owner.email,
            'trial_payment_failed',
            { ...lifecycleProps(subscription, workspaceId, owner), invoice_id: invoice.id ?? '', amount_due: invoice.amount_due / 100 },
            { uuid: deterministicUuid(`trial_payment_failed:${invoice.id}`) },
        )
    } catch (err) {
        console.error('[billing analytics] trial payment failure capture failed', err)
    }
}

// The trial that never was: the card had already spent one on another workspace, so the
// subscription was cancelled before anything was charged. Kept under its original name so the
// PostHog funnels built on it survive. Watch it against `checkout_started`: someone who lands here
// and comes back to subscribe for real is the legitimate case, someone who never returns is the
// abuse signal the whole check exists for.
export async function reportTrialSkippedForCardReuse(subscription: Stripe.Subscription, workspaceId: number): Promise<void> {
    try {
        const owner = await resolveWorkspaceOwner(workspaceId)
        if (!owner) return
        await captureServer(owner.email, 'trial_skipped_card_reused', lifecycleProps(subscription, workspaceId, owner), {
            uuid: deterministicUuid(`trial_skipped_card_reused:${subscription.id}`),
        })
    } catch (err) {
        console.error('[billing analytics] skipped trial capture failed', err)
    }
}

// Every paid plan invoice, renewals and add-on prorations alike — billing_reason keeps them
// apart in the dashboard. The amount filter drops the $0 invoice that opens a trial.
export async function reportPlanInvoicePaid(invoice: Stripe.Invoice): Promise<void> {
    try {
        if (!invoice.amount_paid) return
        const subscription = await subscriptionOfInvoice(invoice)
        if (!subscription || isTemplateSubscription(subscription)) return
        if (!quantitiesFromItems(subscription.items?.data ?? []).hasBase) return
        const workspaceId = await findWorkspaceId(subscription)
        if (!workspaceId) return
        const owner = await resolveWorkspaceOwner(workspaceId)
        if (!owner) return
        await captureServer(
            owner.email,
            'invoice_paid',
            { ...lifecycleProps(subscription, workspaceId, owner), invoice_id: invoice.id ?? '', amount_paid: invoice.amount_paid / 100, billing_reason: invoice.billing_reason ?? undefined },
            { uuid: deterministicUuid(`invoice_paid:${invoice.id}`) },
        )
    } catch (err) {
        console.error('[billing analytics] invoice capture failed', err)
    }
}

// --- The plan the mobile app sells through its store (App Store, Google Play) ---

// The store converts the price into the buyer's currency and keeps its commission: the MRR is the
// plan's list price, the one the web quotes.
function storeLifecycleProps(state: StoreSubscriptionState, workspaceId: number, owner: WorkspaceOwner): SubscriptionLifecycleProps {
    const interval = storePlanInterval(state.productId) ?? 'monthly'
    return {
        plan: BASE_PLAN_SLUG,
        workspace_id: workspaceId,
        user_id: owner.userId,
        billing_provider: state.provider,
        store_subscription_id: state.subscriptionId,
        addons: ZERO_QUANTITIES,
        mrr: perMonthCents(ZERO_QUANTITIES, interval, INCLUDED_MACHINE_SIZE) / 100,
        currency: PLAN_CURRENCY,
        billing_period: interval === 'yearly' ? 'annual' : 'monthly',
        trial_start: state.trialStartedAt ?? undefined,
        trial_end: state.trialEndsAt ?? undefined,
    }
}

// The store's own transitions, read against the workspace as it stood before the reading was applied,
// with deterministic uuids so a replayed notification counts once.
export async function reportStoreSubscriptionTransition(state: StoreSubscriptionState, workspaceId: number, previousStatus: string | null, wasPaid: boolean): Promise<void> {
    try {
        const wasLive = LIVE_STATUSES.has(previousStatus ?? '')
        const owner = await resolveWorkspaceOwner(workspaceId)
        if (!owner) return
        const props = storeLifecycleProps(state, workspaceId, owner)

        if (!wasLive && state.status === 'trialing') {
            await captureServer(owner.email, 'trial_started', { ...props, trial_type: 'store_3d', origin: state.provider === 'apple' ? 'ios' : 'android' }, { uuid: deterministicUuid(`trial_started:${state.subscriptionId}`) })
        } else if (!wasLive && state.status === 'active') {
            await captureServer(owner.email, 'subscription_started', props, { uuid: deterministicUuid(`subscription_started:${state.subscriptionId}:${state.periodEnd}`) })
        } else if (previousStatus === 'trialing' && state.status === 'active') {
            await captureServer(owner.email, 'trial_ended', { ...props, ...(await trialCoworkerCounts(workspaceId)) }, { uuid: deterministicUuid(`trial_ended:${state.subscriptionId}`) })
        }

        // The first paid period after the free days. A plan bought without them reported
        // `subscription_started` above instead.
        if (state.paid && !wasPaid && previousStatus === 'trialing') {
            await captureServer(owner.email, 'trial_converted', props, { uuid: deterministicUuid(`trial_converted:${state.subscriptionId}`) })
        }

        if (wasLive && state.status === 'canceled') {
            await captureServer(owner.email, 'subscription_cancelled', { ...props, cancellation_reason: state.revoked ? 'refunded' : 'expired' }, { uuid: deterministicUuid(`subscription_cancelled:${state.subscriptionId}:${state.periodEnd}`) })
        }
    } catch (err) {
        console.error('[billing analytics] store transition capture failed', err)
    }
}

export type WhiteLabelTrialEvent = 'white_label_trial_started' | 'white_label_trial_converted' | 'white_label_trial_canceled' | 'white_label_trial_failed'

// Told under the email of its first owner, once per subscription and event.
export async function reportWhiteLabelTrial(event: WhiteLabelTrialEvent, organizationId: string, subscription: Stripe.Subscription): Promise<void> {
    try {
        const supabase = createServiceRoleClient()
        const { data: owners, error } = await selectMany(supabase, 'organization_members', ['user_id'] as const, { organization_id: organizationId, role: 'owner' }, { column: 'created_at' }, 1)
        if (error) throw new Error(error.message)
        const ownerId = owners?.[0]?.user_id
        if (!ownerId) return
        const email = await accountEmail(createServiceRoleClient(), ownerId)
        if (!email) return
        await captureServer(email, event, { organization_id: organizationId, subscription_id: subscription.id, workspaces: seatsOfSubscription(subscription) }, { uuid: deterministicUuid(`${event}:${subscription.id}`) })
    } catch (err) {
        console.error('[billing analytics] white label trial capture failed', event, err)
    }
}

// A Checkout left for another one that was paid is no abandon: the organization it would open exists,
// or the one it renews runs again. A renewal is read first: its account already owns the ended one.
async function paidSinceExpiry(meta: OrganizationCheckoutMetadata): Promise<boolean> {
    const supabase = createServiceRoleClient()
    if (meta.organizationId) {
        const { data, error } = await selectMaybeSingle(supabase, 'organizations', ['ended_at'] as const, { id: meta.organizationId })
        if (error) throw new Error(error.message)
        return !!data && !data.ended_at
    }
    const { data, error } = await selectMany(supabase, 'organization_members', ['organization_id'] as const, { user_id: meta.userId, role: 'owner' }, undefined, 1)
    if (error) throw new Error(error.message)
    return (data?.length ?? 0) > 0
}

// A Checkout of the white label that Stripe let expire unpaid, under the email of the account that
// opened it.
export async function reportWhiteLabelCheckoutAbandoned(session: Stripe.Checkout.Session): Promise<void> {
    try {
        const meta = readOrganizationCheckoutMetadata(session.metadata)
        if (!meta || (await paidSinceExpiry(meta))) return
        const email = await accountEmail(createServiceRoleClient(), meta.userId)
        if (!email) return
        await captureServer(
            email,
            'white_label_checkout_abandoned',
            { checkout_session_id: session.id, workspaces: meta.workspaces, ...(meta.organizationId ? { organization_id: meta.organizationId } : {}) },
            { uuid: deterministicUuid(`white_label_checkout_abandoned:${session.id}`) },
        )
    } catch (err) {
        console.error('[billing analytics] white label checkout abandon capture failed', err)
    }
}
