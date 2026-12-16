// The rules of the in-app cancel flow, kept pure so the dialog, the server actions and the tests
// read the same answers. Server-safe: no Stripe client, no React.
import { RENEWAL_REMINDER_LEAD_MS, TRIAL_ENDING_LEAD_MS } from '@/ee/lib/lifecycle/sequences'
import { z } from 'zod'

// Stripe's `cancellation_details.feedback` values, minus `customer_service`: there is no support
// interaction in the product for it to be about.
export const CANCEL_REASONS = ['too_expensive', 'unused', 'too_complex', 'low_quality', 'missing_features', 'switched_service', 'other'] as const
export type CancelReason = (typeof CANCEL_REASONS)[number]

// What the customer writes about why they leave, checked the same way in the dialog and on the server.
// Its messages are codes of the `errors` namespace, so the action sends the refusal translated.
export const cancelReasonTextSchema = z.string().trim().min(1, 'cancelReasonRequired').max(1000, 'cancelReasonTooLong')

// What each reason covers, for the model that files a customer's own words under one of them.
export const CANCEL_REASON_GLOSS: Record<CancelReason, string> = {
    too_expensive: 'the price, the cost of the model credit, a tight budget, not worth the money',
    unused: 'not using it, no time for it, no need for it anymore, the project it was for ended or is on hold, only wanted to try it',
    too_complex: 'too hard to set up or to understand, could not get a coworker working, got lost',
    low_quality: 'something broke or was unreliable: bugs, errors, slowness, poor results from the coworkers',
    missing_features: 'a feature, an integration or an app they need does not exist',
    switched_service: 'moving to another tool or product, or building it themselves',
    other: 'a real reason that none of the above covers',
}

// How the customer's own words were read: `rejected` went through on the last try allowed,
// `unchecked` means the model did not answer.
export const CANCEL_REASON_CHECKS = ['genuine', 'rejected', 'unchecked'] as const
export type CancelReasonCheck = (typeof CANCEL_REASON_CHECKS)[number]

export const CANCEL_COMEBACKS = ['coming_back', 'maybe', 'not_coming_back'] as const
export type CancelComeback = (typeof CANCEL_COMEBACKS)[number]

// `trial` is a trial with a card: the one whose end charges a card. A trial without one expires on
// its own and has nothing to cancel, so it gets no flow at all.
export type CancelPhase = 'paid' | 'trial'

// What the flow offers now. A trial gets more days (`trial_days`) and a paying customer a pause of a
// month or two (`pause`), never a discount: a coupon would contradict the plan's one price.
export type RetentionOfferKind = 'pause' | 'trial_days'

// The coupons an offer ever put on a subscription: `base_1usd` (the next month for $1) was the paid
// plan's and `trial_half` (50% off the first month) the trial's until 14/12/2026. Both stay on the
// subscriptions that claimed them.
export type RetentionCouponKind = 'base_1usd' | 'trial_half'

// How long a paying customer can pause instead of leaving. Nothing is billed during the pause.
export const PAUSE_MONTHS = [1, 2] as const
export type PauseMonths = (typeof PAUSE_MONTHS)[number]

// Where the claim writes the first day of the pause, beside the claim stamp: Stripe's `pause_collection`
// carries only its end, and the webhook copies both onto the workspace.
export const PAUSE_STARTS_AT_METADATA_KEY = 'pause_starts_at'

// What a pause of `months` covers: from the end of the period already paid, during which the workspace
// keeps running, to the renewal Stripe bills again at and the machine comes back on. The renewals
// fall on the day of the subscription's anchor, held to the month's last day as Stripe does: a plan
// anchored on the 31st that ends on February 28 comes back on March 31.
export function pauseWindow(periodEnd: Date, months: PauseMonths, anchorDay = periodEnd.getUTCDate()): { startsAt: Date; endsAt: Date } {
    return { startsAt: periodEnd, endsAt: addMonthsOnDay(periodEnd, months, anchorDay) }
}

// Stripe lifts the pause a little before the renewal it ends on, so the invoice of that renewal is
// created once collection is back, and billed rather than voided with the pause.
export const PAUSE_RESUMES_BEFORE_RENEWAL_MS = 60 * 60_000

// The event property of each pause, so the retention events tell the two apart.
export function pauseOfferEvent(months: PauseMonths): `pause_${PauseMonths}m` {
    return `pause_${months}m`
}

// How many days a trial is offered when it cancels, under the ceiling every extension shares.
export const TRIAL_DAYS_OFFER = 5

// The reasons more days can answer. "Too expensive" gets the reminder that the AI can be the
// customer's own subscription instead; the others (bugs, a missing feature, another tool) are not
// a matter of time.
const TRIAL_DAYS_REASONS: ReadonlySet<CancelReason> = new Set(['unused', 'too_complex', 'other'])

// What the trial is shown after its reason: the days, the reminder about its own AI, or nothing.
export type TrialAnswer = 'days' | 'own_ai' | null

export function trialAnswerFor(reason: CancelReason, daysOffered: boolean): TrialAnswer {
    if (reason === 'too_expensive') return 'own_ai'
    return daysOffered && TRIAL_DAYS_REASONS.has(reason) ? 'days' : null
}

// Written on the subscription when an offer is claimed: an offer is given once per workspace, and
// the plan subscription is the workspace's for life.
export const RETENTION_CLAIMED_METADATA_KEY = 'retention_offer_claimed_at'
export const CANCEL_COMEBACK_METADATA_KEY = 'cancel_comeback'
export const CANCEL_REASON_CHECK_METADATA_KEY = 'cancel_reason_check'

// The coupons of the former offers, read back by id. The $1 one was minted per base price, with the
// base's dollars after an underscore, except the $49 base's which kept the bare id.
const BASE_OFFER_COUPON_ID = 'rerun_retention_base_1usd'
const TRIAL_OFFER_COUPON_ID = 'rerun_retention_trial_half'

export function cancelFlowPhase(status: string | null | undefined, hasPaymentMethod: boolean): CancelPhase | null {
    if (status === 'active') return 'paid'
    if (status === 'trialing' && hasPaymentMethod) return 'trial'
    return null
}

// When the "remind me" email goes out, or null once that moment has passed: the first screen of the
// flow is then skipped, since it would promise an email that can no longer be sent in time.
export function reminderDate(phase: CancelPhase, endsAt: Date, now: Date): Date | null {
    const lead = phase === 'paid' ? RENEWAL_REMINDER_LEAD_MS : TRIAL_ENDING_LEAD_MS
    const at = new Date(endsAt.getTime() - lead)
    return at > now ? at : null
}

// The share of this period's bill that is still ahead, which leaving now does not give back.
export function paidLeftCents(monthlyCents: number, periodStart: Date, periodEnd: Date, now: Date): number {
    const length = periodEnd.getTime() - periodStart.getTime()
    if (length <= 0) return 0
    const left = Math.min(1, Math.max(0, (periodEnd.getTime() - now.getTime()) / length))
    return Math.round(monthlyCents * left)
}

// One offer per workspace, whichever it was: a workspace that claimed the former $1 month or half off
// is not offered a pause on top.
export function retentionOfferFor(phase: CancelPhase, subscription: { metadata: Record<string, string> | null | undefined }): RetentionOfferKind | null {
    if (subscription.metadata?.[RETENTION_CLAIMED_METADATA_KEY]) return null
    return phase === 'trial' ? 'trial_days' : 'pause'
}

export function retentionOfferOfCoupon(couponId: string | null | undefined): RetentionCouponKind | null {
    if (couponId === BASE_OFFER_COUPON_ID || couponId?.startsWith(`${BASE_OFFER_COUPON_ID}_`)) return 'base_1usd'
    if (couponId === TRIAL_OFFER_COUPON_ID) return 'trial_half'
    return null
}

// `months` later, on `day` of that month or its last day when it is shorter, at the same time of day.
export function addMonthsOnDay(date: Date, months: number, day = date.getUTCDate()): Date {
    const next = new Date(date)
    next.setUTCDate(1)
    next.setUTCMonth(date.getUTCMonth() + months)
    const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate()
    next.setUTCDate(Math.min(day, lastDay))
    return next
}

export function addMonths(date: Date, months: number): Date {
    const next = new Date(date)
    next.setUTCMonth(next.getUTCMonth() + months)
    return next
}

export function addOneMonth(date: Date): Date {
    return addMonths(date, 1)
}
