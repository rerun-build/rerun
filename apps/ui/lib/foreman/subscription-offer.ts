import { isMobileClient, LOW_CREDIT_SHARE, type ForemanClient } from '@rerun/contracts'

import type { ChatParams } from '@/lib/chat/start-chat'
import type { RerunCredit } from '@/lib/engine/ai-sources'

// When the Chief of Staff leaves the card that offers to run the team on a plan the person already
// pays for: once their first coworker is there, then once more when their credit runs low, only if
// they had said "Not now" the first time.
export const SUBSCRIPTION_OFFER_MOMENTS = ['first_coworker', 'low_credit'] as const

export type SubscriptionOfferMoment = (typeof SUBSCRIPTION_OFFER_MOMENTS)[number]

// Kept in the Chief of Staff's notes on the workspace (`answers.foreman`): the moments a person
// answered "Not now" to, when the one relaunch was handed to the Chief of Staff, and when the pop-in
// that does without the Chief of Staff was shown (`planNudgeDue` of @rerun/contracts).
export type SubscriptionOfferNotes = { declined?: SubscriptionOfferMoment[]; relaunchedAt?: string; nudgeShownAt?: string[] }

export function isSubscriptionOfferMoment(value: unknown): value is SubscriptionOfferMoment {
    return typeof value === 'string' && (SUBSCRIPTION_OFFER_MOMENTS as readonly string[]).includes(value)
}

// Only the web and desktop app draw the card: the phone shows a bare step, and an API caller nothing.
export function drawsPlanCard(client: ForemanClient, source: ChatParams['source']): boolean {
    return source !== 'api' && !isMobileClient(client)
}

export function offerDeclined(notes: SubscriptionOfferNotes | undefined, moment: SubscriptionOfferMoment): boolean {
    return !!notes?.declined?.includes(moment)
}

// The one relaunch: they said "Not now" when their first coworker came, nothing of their own is plugged
// in since, the credit fell under its low share, and it was not handed over yet. Nothing to relaunch on
// where no credit is metered (a self-hosted install, a lifetime plan without any).
export function subscriptionRelaunchDue(notes: SubscriptionOfferNotes | undefined, ownPlanConnected: boolean, credit: RerunCredit): boolean {
    if (ownPlanConnected || !offerDeclined(notes, 'first_coworker') || notes?.relaunchedAt) return false
    if (credit.none || credit.budgetMicros <= 0) return false
    return credit.budgetMicros - credit.usedMicros < credit.budgetMicros * LOW_CREDIT_SHARE
}
