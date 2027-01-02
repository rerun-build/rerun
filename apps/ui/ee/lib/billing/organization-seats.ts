import type Stripe from 'stripe'

import type { Database } from '@/app/api/database.types'
import { subscriptionCancelAtIso, subscriptionPeriodEndIso } from '@/ee/lib/billing/marketplace'
import { idOf } from '@/ee/lib/billing/stripe'
import { ENDED_SUBSCRIPTION_STATUSES, isUnpaidTrial, seatsOfSubscription } from '@/ee/lib/billing/white-label'
import { currencyOf, WHITE_LABEL_TRIAL_WORKSPACES } from '@rerun/contracts'

type OrganizationRow = Database['public']['Tables']['organizations']['Row']
type OrganizationUpdate = Database['public']['Tables']['organizations']['Update']

// The column's own bound: a quantity typed by hand in the dashboard never breaks the write.
const MAX_SEATS_COLUMN = 1000

type StandingColumns = Pick<OrganizationUpdate, 'stripe_customer_id' | 'stripe_subscription_id' | 'subscription_status' | 'billing_currency' | 'current_period_end' | 'cancel_at' | 'trial_ends_at'>

// Where the subscription stands, its places aside. The date its trial ends is kept once the trial is over,
// never cleared: it is what says the organization had its trial.
export function standingColumns(subscription: Stripe.Subscription): StandingColumns {
    return {
        stripe_customer_id: idOf(subscription.customer),
        stripe_subscription_id: subscription.id,
        subscription_status: subscription.status,
        billing_currency: currencyOf(subscription.currency),
        current_period_end: subscriptionPeriodEndIso(subscription),
        cancel_at: subscriptionCancelAtIso(subscription),
        ...(subscription.trial_end ? { trial_ends_at: new Date(subscription.trial_end * 1000).toISOString() } : {}),
    }
}

// While its trial runs, an organization holds one workspace whatever it chose: the rest opens when
// Stripe bills them.
export function subscriptionColumns(subscription: Stripe.Subscription): StandingColumns & Pick<OrganizationUpdate, 'max_workspaces' | 'scheduled_seats'> {
    const seats = billedSeats(subscription)
    return {
        ...standingColumns(subscription),
        max_workspaces: subscription.status === 'trialing' ? Math.min(seats, WHITE_LABEL_TRIAL_WORKSPACES) : seats,
        scheduled_seats: null,
    }
}

function billedSeats(subscription: Stripe.Subscription): number {
    return Math.min(seatsOfSubscription(subscription), MAX_SEATS_COLUMN)
}

export type HeldSeats = {
    // Paid for until the end of the period.
    seats: number
    // Fewer, from the next period on.
    scheduled: number | null
}

type SeatsRow = Pick<OrganizationRow, 'prorated_seats' | 'max_workspaces' | 'current_period_end' | 'trial_ends_at' | 'trial_converted_at'>

// Mid-period the count only ever goes up: a raise lands at once, a lower quantity waits for the period to
// advance, so an agency never loses the places it paid for. Nothing is paid for during a trial, so
// nothing is held. A subscription that ended has no next period, so no cut to come. Prorated, the quantity
// says nothing of what the organization may hold: its ceiling does.
export function heldSeats(row: SeatsRow, subscription: Stripe.Subscription): HeldSeats {
    if (row.prorated_seats) return { seats: row.max_workspaces, scheduled: null }
    const billed = billedSeats(subscription)
    if (isUnpaidTrial(row) || billed >= row.max_workspaces || periodAdvanced(row.current_period_end, subscription)) return { seats: billed, scheduled: null }
    return { seats: row.max_workspaces, scheduled: ENDED_SUBSCRIPTION_STATUSES.includes(subscription.status) ? null : billed }
}

function periodAdvanced(knownEnd: string | null, subscription: Stripe.Subscription): boolean {
    const end = subscriptionPeriodEndIso(subscription)
    return !knownEnd || (!!end && Date.parse(end) > Date.parse(knownEnd))
}
