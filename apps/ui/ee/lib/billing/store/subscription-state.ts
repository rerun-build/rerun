import type { Database } from '@/app/api/database.types'
import { maxLimit, mergeHeldLimits, type HeldLimitColumns } from '@/ee/lib/billing/held-limits'
import { hasPeriodAdvanced, rerunPeriodUpdate } from '@/ee/lib/billing/period'
import { BASE_PLAN_SLUG, baseLimitsToColumns } from '@/ee/lib/billing/plans'
import { TRIAL_ACTIVE_AGENTS, type StoreProvider } from '@rerun/contracts'

type WorkspaceUpdate = Database['public']['Tables']['workspaces']['Update']

// An auto-renewable subscription of a store as the hub reads it, the plan or an option, whichever
// store sells it: Apple's transaction and renewal info, Google's subscription purchase, each mapped
// onto this one shape. Every reading is the whole state at that moment, never a delta, so
// notifications arriving out of order converge on the latest one.
export type StoreSubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled'

export type StoreSubscriptionState = {
    provider: StoreProvider
    // Apple's originalTransactionId, Google's purchase token: the same for every renewal.
    subscriptionId: string
    // The subscription this one takes over: Google mints a new purchase token for a re-signup
    // before the old one lapsed and for a change of level, and names the old one here.
    replacesSubscriptionId?: string | null
    // The uuid the app passed to the purchase, null when the store gave none back.
    accountToken: string | null
    environment: string
    productId: string
    status: StoreSubscriptionStatus
    // Set while the free days run, from the transaction that started them.
    trialStartedAt: string | null
    trialEndsAt: string | null
    periodEnd: string | null
    // When access ends because auto-renewal was switched off in the store, null while it renews.
    cancelAt: string | null
    // A paid period is behind this reading: the first one stamps first_paid_at.
    paid: boolean
    // Refunded or revoked by the store, reported apart from a plain expiry.
    revoked: boolean
}

export const STORE_WORKSPACE_COLUMNS = [
    'id',
    'current_period_end',
    'subscription_status',
    'subscription_cancel_requested_at',
    'first_paid_at',
    'max_agents',
    'max_seats',
    'rerun_budget_micros',
    'billing_provider',
    'store_subscription_id',
    'store_account_token',
    'store_product_id',
    'trial_ends_at',
    'is_sandbox',
    'plan',
    'organization_id',
    'stripe_subscription_id',
    'stripe_addons_subscription_id',
    'stripe_price_id',
    'subscription_cancel_at',
    'machine_size',
    'storage_packs',
] as const

export type StoreWorkspaceRow = HeldLimitColumns & {
    current_period_end: string | null
    subscription_status: string | null
    subscription_cancel_requested_at: string | null
    first_paid_at: string | null
}

// The columns a reading of the plan writes onto its workspace, mirroring what
// applySubscriptionToWorkspace does for a Stripe subscription:
// - trialing and active carry the whole plan: base limits held mid-period, the credit window moved
//   with the period, the trial's cap on coworkers and its signup credit;
// - past_due only flags the failure, once, the way markSubscriptionPastDue does, and the teardown
//   counts its grace from it;
// - canceled only ends the right to run, the way markSubscriptionCanceled does.
// A store plan has no pause: both columns are cleared on every reading. `trial_ends_at` and
// `trial_started_at` are never cleared: non-null marks the workspace's trial spent. The machine
// columns are the caller's, which reads the options beside the plan.
export function storeWorkspaceUpdate(existing: StoreWorkspaceRow | null, state: StoreSubscriptionState, now: Date): WorkspaceUpdate {
    const linkage: WorkspaceUpdate = {
        billing_provider: state.provider,
        store_subscription_id: state.subscriptionId,
        store_environment: state.environment,
        store_product_id: state.productId,
        subscription_status: state.status,
        subscription_cancel_at: state.cancelAt,
        subscription_cancel_requested_at: state.cancelAt ? (existing?.subscription_cancel_requested_at ?? now.toISOString()) : null,
        pause_starts_at: null,
        pause_ends_at: null,
        ...(state.trialEndsAt ? { trial_ends_at: state.trialEndsAt } : {}),
        ...(state.trialStartedAt ? { trial_started_at: state.trialStartedAt } : {}),
        ...(state.paid && !existing?.first_paid_at ? { first_paid_at: now.toISOString() } : {}),
    }

    if (state.status === 'canceled') return linkage
    if (state.status === 'past_due') {
        return { ...linkage, ...(existing?.subscription_status === 'past_due' ? {} : { payment_failed_at: now.toISOString() }) }
    }

    const derived = baseLimitsToColumns()
    const advanced = hasPeriodAdvanced(existing?.current_period_end, state.periodEnd)
    const limits = advanced || !existing ? derived : mergeHeldLimits(existing, derived)
    const update: WorkspaceUpdate = {
        ...linkage,
        current_period_end: state.periodEnd,
        plan: BASE_PLAN_SLUG,
        ...limits,
        ...rerunPeriodUpdate(advanced, state.status, now.toISOString()),
    }

    if (state.status === 'trialing') {
        update.rerun_budget_micros = existing?.rerun_budget_micros ?? 0
        update.max_agents = maxLimit(existing?.max_agents ?? TRIAL_ACTIVE_AGENTS, TRIAL_ACTIVE_AGENTS)
    }
    return update
}

// A reading of a period older than the one the workspace already holds: an Apple notification
// delivered late (a SUBSCRIBED landing after the DID_RENEW that followed it) carries the transaction
// of its own day, which read now would say the subscription lapsed. The same period, a refund or an
// expiry of it, is not older and goes through. A refund is final for its period: a renewal of that
// same period retried after it (a notification our hub failed once) does not open it again.
export function isStaleReading(existing: { subscriptionId: string | null; periodEnd: string | null; revoked?: boolean } | null, state: StoreSubscriptionState): boolean {
    if (!existing?.periodEnd || !state.periodEnd || existing.subscriptionId !== state.subscriptionId) return false
    if (existing.revoked && !state.revoked && Date.parse(state.periodEnd) <= Date.parse(existing.periodEnd)) return true
    return Date.parse(state.periodEnd) < Date.parse(existing.periodEnd)
}
