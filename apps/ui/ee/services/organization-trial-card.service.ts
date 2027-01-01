import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type Stripe from 'stripe'

import type { Database } from '@/app/api/database.types'
import { stripe } from '@/ee/lib/billing/stripe'
import { checkoutPaymentMethodId } from '@/ee/services/billing'
import { selectMany } from '@/supabase/supabase-helpers'

// One free trial per card, whichever organization it opens or starts.

type Client = SupabaseClient<Database>

// What a trial refused for its card is cancelled with, so a second delivery of the session knows it.
const TRIAL_CARD_REUSED = 'organization_trial_card_reused'

export function isRefusedTrial(subscription: Stripe.Subscription): boolean {
    return subscription.status === 'canceled' && subscription.cancellation_details?.comment === TRIAL_CARD_REUSED
}

// The card the trial was opened with. Never in the way of the organization: a card Stripe does not
// describe opens its trial, like a plan's (trial-card.service).
async function trialCardFingerprint(session: Stripe.Checkout.Session, subscription: Stripe.Subscription): Promise<string | null> {
    try {
        const paymentMethodId = await checkoutPaymentMethodId(session, subscription)
        if (!paymentMethodId) return null
        return (await stripe.paymentMethods.retrieve(paymentMethodId)).card?.fingerprint ?? null
    } catch (err) {
        console.error('[organizations] the card of a trial could not be read, its trial goes through', subscription.id, err)
        return null
    }
}

// Another subscription's: the webhook and the agency's browser deliver one session at once, and the
// organization the other delivery just wrote for this subscription is not a second trial.
async function cardHadTrial(supabase: Client, fingerprint: string, subscriptionId: string): Promise<boolean> {
    const { data, error } = await selectMany(supabase, 'organizations', ['id'] as const, { trial_card_fingerprint: fingerprint, stripe_subscription_id: { neq: subscriptionId } }, undefined, 1)
    if (error) throw new Error(error.message)
    return (data?.length ?? 0) > 0
}

// The fingerprint the organization keeps, null for a subscription without a trial. `trialUsed`: its card
// already had one, so the subscription is cancelled before its end and nothing is charged. The agency is
// offered to subscribe with the first month paid.
export async function claimTrialCard(supabase: Client, session: Stripe.Checkout.Session, subscription: Stripe.Subscription): Promise<{ fingerprint: string | null } | 'trialUsed'> {
    if (subscription.status !== 'trialing') return { fingerprint: null }
    const fingerprint = await trialCardFingerprint(session, subscription)
    if (!fingerprint || !(await cardHadTrial(supabase, fingerprint, subscription.id))) return { fingerprint }
    await stripe.subscriptions.cancel(subscription.id, { cancellation_details: { comment: TRIAL_CARD_REUSED } }, { idempotencyKey: `org-trial-card-block:${subscription.id}` })
    return 'trialUsed'
}
