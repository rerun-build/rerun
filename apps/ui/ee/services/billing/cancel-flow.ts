import { planPriceCents } from '@/ee/lib/billing/plans'
import { CANCEL_COMEBACK_METADATA_KEY, CANCEL_REASON_CHECK_METADATA_KEY, RETENTION_CLAIMED_METADATA_KEY, TRIAL_DAYS_OFFER, addOneMonth, cancelFlowPhase, offerPriceCents, paidLeftCents, reminderDate, retentionCouponId, retentionCouponParams, retentionOfferFor, type CancelComeback, type CancelPhase, type CancelReason, type CancelReasonCheck, type RetentionOfferKind } from '@/ee/lib/billing/cancel-flow'
import { grantableTrialDays } from '@/lib/onboarding/trial-extension'
import { ARCHIVE_RETENTION_DAYS } from '@/lib/archive/retention'
import { BOX_DELETION_GRACE_MS } from '@/ee/lib/billing/grace'
import { stripeTimestampIso, subscriptionPeriodEndIso } from '@/ee/lib/billing/marketplace'
import { baseItemCents, intervalOfItems, isBasePriceId, legacyBaseDiscountCents, machineOfItems, quantitiesFromItems, stripe } from '@/ee/lib/billing/stripe'
import type { Database } from '@/app/api/database.types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { getSessionWorkspace } from '@/supabase/session/getServerSession'
import { AppError } from '@/lib/i18n/action-error'
import type Stripe from 'stripe'
import { releasePendingSwitch } from './plan-change'
import { requireEditablePlanSubscription, subscriptionHasPaymentMethod } from './subscription'

export type CancelFlowOffer =
    | {
          kind: 'base_1usd'
          priceCents: number
          fullPriceCents: number
          // The base plan alone at the price this workspace pays, which the $1 offer is worded against.
          basePriceCents: number
          billedOn: string
          fullPriceFrom: string
      }
    // `endsAt` is the end of the trial once the days are added.
    | { kind: 'trial_days'; days: number; endsAt: string }

// Everything the cancel dialog quotes, read off the live subscription so the figures it shows are
// the ones Stripe will bill. Dates are ISO, formatted by the dialog in the reader's time zone.
export type CancelFlowState = {
    // The moment these figures were read, which the dialog counts days and draws its timeline from.
    now: string
    phase: CancelPhase
    // The renewal for a paying customer, the first charge for a trial: when access ends if they go.
    endsAt: string
    // How long the paused workspace is kept once access ends: a trial is paused two hours after its
    // notice, a paid plan on the spot, and the archive lives on for its retention after that.
    keptUntil: string
    reminderAt: string | null
    paidLeftCents: number
    offer: CancelFlowOffer | null
}

const DAY_MS = 24 * 60 * 60_000
const DAY_SECONDS = 24 * 60 * 60

type CancellableSubscription = { workspaceId: number; subscription: Stripe.Subscription; phase: CancelPhase; endsAt: Date }

async function requireCancellableSubscription(): Promise<CancellableSubscription> {
    const { workspaceId, subscription } = await requireEditablePlanSubscription()
    const phase = cancelFlowPhase(subscription.status, await subscriptionHasPaymentMethod(subscription))
    if (!phase) throw new AppError('trialNothingToCancel')

    const endsAtIso = phase === 'trial' ? stripeTimestampIso(subscription.trial_end) : subscriptionPeriodEndIso(subscription)
    if (!endsAtIso) throw new AppError('readBillingPeriodFailed')
    return { workspaceId, subscription, phase, endsAt: new Date(endsAtIso) }
}

// What one period of the plan costs this workspace before tax, a grandfathered base price included.
function planPeriodCents(subscription: Stripe.Subscription): number {
    const { quantities } = quantitiesFromItems(subscription.items.data)
    return planPriceCents(quantities, intervalOfItems(subscription.items.data), machineOfItems(subscription.items.data).size) - legacyBaseDiscountCents(subscription.items.data)
}

// The offers are priced on a month: a yearly plan gets none.
function retentionOfferOf({ subscription, phase }: CancellableSubscription): RetentionOfferKind | null {
    if (intervalOfItems(subscription.items.data) === 'yearly') return null
    return retentionOfferFor(phase, {
        metadata: subscription.metadata,
        discountCount: subscription.discounts?.length ?? 0,
        legacyBase: legacyBaseDiscountCents(subscription.items.data) > 0,
    })
}

// The days a cancelling trial can still be given, under the ceiling every extension shares.
function trialDaysLeftToGive(subscription: Stripe.Subscription): number {
    if (!subscription.trial_start || !subscription.trial_end) return 0
    return grantableTrialDays({ startedAt: new Date(subscription.trial_start * 1000), endsAt: new Date(subscription.trial_end * 1000) }, TRIAL_DAYS_OFFER)
}

function offerOf(cancellable: CancellableSubscription): CancelFlowOffer | null {
    const { subscription, endsAt } = cancellable
    const kind = retentionOfferOf(cancellable)
    if (kind === 'trial_days') {
        const days = trialDaysLeftToGive(subscription)
        return days > 0 ? { kind, days, endsAt: new Date(endsAt.getTime() + days * DAY_MS).toISOString() } : null
    }
    if (kind !== 'base_1usd') return null
    const monthlyCents = planPeriodCents(subscription)
    const baseCents = baseItemCents(subscription.items.data)
    return { kind, priceCents: offerPriceCents(monthlyCents, baseCents), fullPriceCents: monthlyCents, basePriceCents: baseCents, billedOn: endsAt.toISOString(), fullPriceFrom: addOneMonth(endsAt).toISOString() }
}

function periodStartOf(subscription: Stripe.Subscription): Date | null {
    const start = subscription.items.data.find(item => isBasePriceId(item.price?.id))?.current_period_start
    return start ? new Date(start * 1000) : null
}

export async function getCancelFlowState(): Promise<CancelFlowState> {
    const cancellable = await requireCancellableSubscription()
    const { subscription, phase, endsAt } = cancellable
    if (subscription.cancel_at_period_end) throw new AppError('alreadyCancelling')

    const now = new Date()
    const monthlyCents = planPeriodCents(subscription)
    const periodStart = periodStartOf(subscription)

    return {
        now: now.toISOString(),
        phase,
        endsAt: endsAt.toISOString(),
        keptUntil: new Date(endsAt.getTime() + (phase === 'trial' ? BOX_DELETION_GRACE_MS : 0) + ARCHIVE_RETENTION_DAYS * DAY_MS).toISOString(),
        reminderAt: reminderDate(phase, endsAt, now)?.toISOString() ?? null,
        paidLeftCents: phase === 'paid' && periodStart ? paidLeftCents(monthlyCents, periodStart, endsAt, now) : 0,
        offer: offerOf(cancellable),
    }
}

// Cancels at the end of the period, never on the spot: a paying customer keeps what they paid for,
// a trial runs to its end and is never charged. The customer's own words land in
// `cancellation_details.comment` and the reason they were filed under in `feedback`, where
// the `customer.subscription.updated` webhook reads it into `subscription_cancel_requested`, which is
// also the one writer of `subscription_cancel_at`.
export async function cancelSubscription(input: { reason: CancelReason; comeback: CancelComeback; comment: string; check: CancelReasonCheck }): Promise<void> {
    const { subscription: loaded } = await requireCancellableSubscription()
    if (loaded.cancel_at_period_end) return
    const subscription = await releasePendingSwitch(loaded)

    await stripe.subscriptions.update(subscription.id, {
        cancel_at_period_end: true,
        cancellation_details: { feedback: input.reason, comment: input.comment },
        metadata: { [CANCEL_COMEBACK_METADATA_KEY]: input.comeback, [CANCEL_REASON_CHECK_METADATA_KEY]: input.check },
    })
}

export async function resumeSubscription(): Promise<void> {
    const { subscription } = await requireEditablePlanSubscription()
    if (!subscription.cancel_at_period_end) return

    await stripe.subscriptions.update(subscription.id, { cancel_at_period_end: false })
}

// Created on first use and found again by its fixed id afterwards. The $1 coupon is limited to the
// base plan's product, so the add-ons keep their price.
async function ensureRetentionCoupon(subscription: Stripe.Subscription): Promise<string> {
    const baseCents = baseItemCents(subscription.items.data)
    const id = retentionCouponId(baseCents)
    try {
        return (await stripe.coupons.retrieve(id)).id
    } catch (err) {
        if ((err as { code?: string }).code !== 'resource_missing') throw err
    }

    const product = subscription.items.data.find(item => isBasePriceId(item.price?.id))?.price.product
    if (!product) throw new AppError('noPlanSubscription')
    const productId = typeof product === 'string' ? product : product.id
    return (await stripe.coupons.create({ id, ...retentionCouponParams(baseCents), applies_to: { products: [productId] } })).id
}

// The offer is checked again here rather than trusted from the dialog: it is once per workspace, and
// the claim stamp on the subscription is what makes it so. The days move the end of the trial and
// stamp the claim in the same update, so neither can happen without the other.
export async function claimRetentionOffer(): Promise<RetentionOfferKind> {
    const cancellable = await requireCancellableSubscription()
    const { subscription } = cancellable
    const offer = offerOf(cancellable)
    if (!offer) throw new AppError('offerUnavailable')

    if (offer.kind === 'trial_days') {
        if (!subscription.trial_end) throw new AppError('offerUnavailable')
        await stripe.subscriptions.update(
            subscription.id,
            { trial_end: subscription.trial_end + offer.days * DAY_SECONDS, proration_behavior: 'none', metadata: { [RETENTION_CLAIMED_METADATA_KEY]: new Date().toISOString() } },
            { idempotencyKey: `retention-offer:${subscription.id}` },
        )
        return offer.kind
    }

    const coupon = await ensureRetentionCoupon(subscription)
    await stripe.subscriptions.update(
        subscription.id,
        {
            discounts: [{ coupon }],
            metadata: { [RETENTION_CLAIMED_METADATA_KEY]: new Date().toISOString() },
        },
        { idempotencyKey: `retention-offer:${subscription.id}` },
    )
    return offer.kind
}

// The paying customer's "remind me before I'm charged". A trial needs nothing stored: the email the
// day before its first charge goes out to every trial already.
export async function requestRenewalReminder(): Promise<string> {
    const { workspaceId, phase, endsAt } = await requireCancellableSubscription()
    if (phase !== 'paid') throw new AppError('onlyPaidPlanRenews')

    const at = reminderDate(phase, endsAt, new Date())
    if (!at) throw new AppError('renewsTooSoon')

    const { user } = await getSessionWorkspace()
    if (!user?.id) throw new AppError('notAuthenticated')

    const supabase = createServiceRoleClient()
    const { error } = await supabase
        .from('workspaces')
        .update<Database['public']['Tables']['workspaces']['Update']>({ renewal_reminder_at: at.toISOString(), renewal_reminder_user_id: user.id })
        .eq('id', workspaceId)
    if (error) throw error
    return at.toISOString()
}
