import { currencyOf, planPriceCents } from '@/ee/lib/billing/plans'
import { CANCEL_COMEBACK_METADATA_KEY, CANCEL_REASON_CHECK_METADATA_KEY, PAUSE_MONTHS, PAUSE_STARTS_AT_METADATA_KEY, RETENTION_CLAIMED_METADATA_KEY, TRIAL_DAYS_OFFER, cancelFlowPhase, paidLeftCents, PAUSE_RESUMES_BEFORE_RENEWAL_MS, pauseWindow, reminderDate, retentionOfferFor, type CancelComeback, type CancelPhase, type CancelReason, type CancelReasonCheck, type PauseMonths, type RetentionOfferKind } from '@/ee/lib/billing/cancel-flow'
import { grantableTrialDays } from '@/lib/onboarding/trial-extension'
import { pausedArchiveExpiry } from '@/lib/archive/latest'
import { ARCHIVE_RETENTION_DAYS } from '@/lib/archive/retention'
import { trialStartOf } from '@/ee/lib/billing/currency-change'
import { BOX_DELETION_GRACE_MS } from '@/ee/lib/billing/grace'
import { stripeTimestampIso, subscriptionPeriodEndIso } from '@/ee/lib/billing/marketplace'
import { intervalOfItems, isBasePriceId, legacyBaseDiscountCents, machineOfItems, quantitiesFromItems, stripe } from '@/ee/lib/billing/stripe'
import type { Database } from '@/app/api/database.types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { getSessionWorkspace } from '@/supabase/session/getServerSession'
import { AppError } from '@/lib/i18n/action-error'
import type Stripe from 'stripe'
import { releasePendingSwitch, withTrialExtension } from './plan-change'
import { PARTNER_OFFER_KIND, partnerOfferOf, requireEditablePlanSubscription, subscriptionHasPaymentMethod } from './subscription'
import { DAY_MS } from '@rerun/contracts'

export type CancelFlowOffer =
    // `startsAt` is the end of the period already paid, which the workspace runs to; each option's
    // `endsAt` is when it comes back and Stripe bills again.
    | { kind: 'pause'; startsAt: string; options: { months: PauseMonths; endsAt: string }[] }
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
    // The first renewal the card pays, which the reminder warns of: `endsAt`, or later while a partner's
    // offer covers the renewals.
    renewsAt: string
    // How long the paused workspace is kept once access ends: a trial is paused two hours after its
    // notice, a paid plan on the spot, and the archive lives on for its retention after that.
    keptUntil: string
    reminderAt: string | null
    paidLeftCents: number
    offer: CancelFlowOffer | null
    // The pause of the cancel flow is under way: nothing runs nor is billed, so leaving ends the plan
    // on the spot rather than at a date.
    paused: boolean
}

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
    return planPriceCents(quantities, intervalOfItems(subscription.items.data), machineOfItems(subscription.items.data).size, currencyOf(subscription.currency)) - legacyBaseDiscountCents(subscription)
}

// The renewal a reminder warns of: the first one the card pays, after the months a partner's offer
// covers. Access still ends at `endsAt` if the plan is cancelled.
async function firstChargeAt({ subscription, phase, endsAt }: CancellableSubscription): Promise<Date> {
    if (phase !== 'paid' || subscription.metadata?.kind !== PARTNER_OFFER_KIND) return endsAt
    const offer = partnerOfferOf(await stripe.subscriptions.retrieve(subscription.id, { expand: ['discounts.source.coupon'] }))
    return offer ? new Date(offer.endsAt) : endsAt
}

// A pause is counted in months of a monthly plan: a yearly plan gets none, nor does one already paused.
function retentionOfferOf({ subscription, phase }: CancellableSubscription): RetentionOfferKind | null {
    if (intervalOfItems(subscription.items.data) === 'yearly' || subscription.pause_collection) return null
    return retentionOfferFor(phase, { metadata: subscription.metadata })
}

// The days a cancelling trial can still be given, under the ceiling every extension shares.
function trialDaysLeftToGive(subscription: Stripe.Subscription): number {
    const startedAt = trialStartOf(subscription)
    if (!startedAt || !subscription.trial_end) return 0
    return grantableTrialDays({ startedAt: new Date(startedAt * 1000), endsAt: new Date(subscription.trial_end * 1000) }, TRIAL_DAYS_OFFER)
}

function offerOf(cancellable: CancellableSubscription): CancelFlowOffer | null {
    const { subscription, endsAt } = cancellable
    const kind = retentionOfferOf(cancellable)
    if (kind === 'trial_days') {
        const days = trialDaysLeftToGive(subscription)
        return days > 0 ? { kind, days, endsAt: new Date(endsAt.getTime() + days * DAY_MS).toISOString() } : null
    }
    if (kind !== 'pause') return null
    return { kind, startsAt: endsAt.toISOString(), options: PAUSE_MONTHS.map(months => ({ months, endsAt: pauseWindow(endsAt, months, anchorDayOf(subscription)).endsAt.toISOString() })) }
}

// The day of the month the subscription renews on.
function anchorDayOf(subscription: Stripe.Subscription): number | undefined {
    return subscription.billing_cycle_anchor ? new Date(subscription.billing_cycle_anchor * 1000).getUTCDate() : undefined
}

function periodStartOf(subscription: Stripe.Subscription): Date | null {
    const start = subscription.items.data.find(item => isBasePriceId(item.price?.id))?.current_period_start
    return start ? new Date(start * 1000) : null
}

export async function getCancelFlowState(): Promise<CancelFlowState> {
    const cancellable = await requireCancellableSubscription()
    const { workspaceId, subscription, phase, endsAt } = cancellable
    if (subscription.cancel_at_period_end) throw new AppError('alreadyCancelling')

    const now = new Date()
    const renewsAt = await firstChargeAt(cancellable)
    const monthlyCents = planPeriodCents(subscription)
    const periodStart = periodStartOf(subscription)
    // Cancelled during its pause, a workspace is already archived: its data is kept until that archive
    // expires, and the period running was never billed.
    const paused = pauseStarted(subscription, now)
    const archiveExpiry = paused ? await pausedArchiveExpiry(createServiceRoleClient(), workspaceId) : null

    return {
        now: now.toISOString(),
        phase,
        endsAt: endsAt.toISOString(),
        renewsAt: renewsAt.toISOString(),
        keptUntil: (archiveExpiry ?? new Date(endsAt.getTime() + (phase === 'trial' ? BOX_DELETION_GRACE_MS : 0) + ARCHIVE_RETENTION_DAYS * DAY_MS)).toISOString(),
        reminderAt: reminderDate(phase, renewsAt, now)?.toISOString() ?? null,
        paidLeftCents: phase === 'paid' && periodStart && !paused ? paidLeftCents(monthlyCents, periodStart, endsAt, now) : 0,
        offer: offerOf(cancellable),
        paused,
    }
}

// The pause of the cancel flow, once the period paid before it is over.
function pauseStarted(subscription: Stripe.Subscription, now: Date): boolean {
    const startsAt = subscription.metadata?.[PAUSE_STARTS_AT_METADATA_KEY]
    return !!subscription.pause_collection && !!startsAt && Date.parse(startsAt) <= now.getTime()
}

// Cancels at the end of the period, never on the spot: a paying customer keeps what they paid for,
// a trial runs to its end and is never charged. The customer's own words land in
// `cancellation_details.comment` and the reason they were filed under in `feedback`, where
// the `customer.subscription.updated` webhook reads it into `subscription_cancel_requested`, which is
// also the one writer of `subscription_cancel_at`.
//
// A pause under way is the exception: nothing is paid for nor running, and the pause lifts an hour
// before the renewal, so a plan left to run to that date would get its machine back for that hour.
// It ends at once, and the archive made when the pause started is what stays.
export async function cancelSubscription(input: { reason: CancelReason; comeback: CancelComeback; comment: string; check: CancelReasonCheck }): Promise<void> {
    const { subscription: loaded } = await requireCancellableSubscription()
    if (loaded.cancel_at_period_end) return
    const subscription = await releasePendingSwitch(loaded)
    const cancellation_details = { feedback: input.reason, comment: input.comment }
    const metadata = { [CANCEL_COMEBACK_METADATA_KEY]: input.comeback, [CANCEL_REASON_CHECK_METADATA_KEY]: input.check }

    if (pauseStarted(subscription, new Date())) {
        await stripe.subscriptions.update(subscription.id, { metadata })
        await stripe.subscriptions.cancel(subscription.id, { invoice_now: false, prorate: false, cancellation_details }, { idempotencyKey: `cancel-paused:${subscription.id}` })
        return
    }

    await stripe.subscriptions.update(subscription.id, { cancel_at_period_end: true, cancellation_details, metadata })
}

export async function resumeSubscription(): Promise<void> {
    const { subscription } = await requireEditablePlanSubscription()
    if (!subscription.cancel_at_period_end) return

    await stripe.subscriptions.update(subscription.id, { cancel_at_period_end: false })
}

// The offer is checked again here rather than trusted from the dialog: it is once per workspace, and
// the claim stamp on the subscription is what makes it so. The days move the end of the trial and
// stamp the claim in the same update, so neither can happen without the other; so does the pause.
//
// The pause lets the period already paid run its course, then voids every invoice until it ends:
// nothing is charged, the teardown archives the machine for the pause and restores it at the end,
// when Stripe bills again on its own. A switch of plan waiting for the period end is released
// first, as a cancellation does: a yearly invoice voided by the pause would be a free year.
export async function claimRetentionOffer(months?: PauseMonths): Promise<RetentionOfferKind> {
    const cancellable = await requireCancellableSubscription()
    const { workspaceId, subscription, endsAt } = cancellable
    const offer = offerOf(cancellable)
    if (!offer) throw new AppError('offerUnavailable')

    if (offer.kind === 'trial_days') {
        // Read again under the lease every trial extension shares: another one (a getting-started
        // day, the last-day offer) may have moved the end since the dialog opened, or another tab
        // taken the offer or set the trial to cancel.
        const extended = await withTrialExtension(workspaceId, async () => {
            const fresh = await stripe.subscriptions.retrieve(subscription.id)
            if (fresh.status !== 'trialing' || !fresh.trial_end || fresh.cancel_at_period_end || fresh.metadata?.[RETENTION_CLAIMED_METADATA_KEY]) return false
            const days = Math.min(offer.days, trialDaysLeftToGive(fresh))
            if (days <= 0) return false
            await stripe.subscriptions.update(
                fresh.id,
                { trial_end: fresh.trial_end + days * DAY_SECONDS, proration_behavior: 'none', metadata: { [RETENTION_CLAIMED_METADATA_KEY]: new Date().toISOString() } },
                { idempotencyKey: `retention-offer:${fresh.id}` },
            )
            return true
        })
        if (!extended) throw new AppError('offerUnavailable')
        return offer.kind
    }

    if (!months || !PAUSE_MONTHS.includes(months)) throw new AppError('offerUnavailable')
    const pause = pauseWindow(endsAt, months, anchorDayOf(subscription))
    const resumesAt = new Date(pause.endsAt.getTime() - PAUSE_RESUMES_BEFORE_RENEWAL_MS)
    const released = await releasePendingSwitch(subscription)
    await stripe.subscriptions.update(
        released.id,
        {
            pause_collection: { behavior: 'void', resumes_at: Math.floor(resumesAt.getTime() / 1000) },
            metadata: { [RETENTION_CLAIMED_METADATA_KEY]: new Date().toISOString(), [PAUSE_STARTS_AT_METADATA_KEY]: pause.startsAt.toISOString() },
        },
        { idempotencyKey: `retention-offer:${released.id}` },
    )
    await writePause(workspaceId, { pause_starts_at: pause.startsAt.toISOString(), pause_ends_at: resumesAt.toISOString() })
    return offer.kind
}

// The webhook writes the same columns from the subscription; written here too so the board knows at
// once, without waiting for Stripe's event.
async function writePause(workspaceId: number, pause: Pick<Database['public']['Tables']['workspaces']['Update'], 'pause_starts_at' | 'pause_ends_at'>): Promise<void> {
    const { error } = await createServiceRoleClient().from('workspaces').update<Database['public']['Tables']['workspaces']['Update']>(pause).eq('id', workspaceId)
    if (error) throw error
}

// "Resume now". Before the pause starts, the period already paid simply runs on. Once it has started,
// the plan starts a new month today and is billed for it, like any renewal: the card is charged at
// once, and a declined charge takes the usual road of a failed payment. The teardown brings the
// machine back on its next sweep, or at once through the webhook's restore request.
export async function resumePausedSubscription(now = new Date()): Promise<void> {
    const { workspaceId, subscription } = await requireEditablePlanSubscription()
    if (!subscription.pause_collection) return

    const started = pauseStarted(subscription, now)
    // The one call of this flow that charges on the spot: two clicks at once (two admins, two tabs)
    // must not start two months.
    await stripe.subscriptions.update(
        subscription.id,
        {
            pause_collection: '',
            metadata: { [PAUSE_STARTS_AT_METADATA_KEY]: '' },
            ...(started ? { billing_cycle_anchor: 'now' as const, proration_behavior: 'none' as const } : {}),
        },
        { idempotencyKey: `resume-pause:${subscription.id}:${subscription.metadata?.[PAUSE_STARTS_AT_METADATA_KEY] ?? ''}` },
    )
    await writePause(workspaceId, { pause_starts_at: null, pause_ends_at: null })
}

// The paying customer's "remind me before I'm charged". A trial needs nothing stored: the email the
// day before its first charge goes out to every trial already.
export async function requestRenewalReminder(): Promise<string> {
    const cancellable = await requireCancellableSubscription()
    const { workspaceId, phase } = cancellable
    if (phase !== 'paid') throw new AppError('onlyPaidPlanRenews')

    const at = reminderDate(phase, await firstChargeAt(cancellable), new Date())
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
