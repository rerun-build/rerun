import 'server-only'
import type Stripe from 'stripe'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { connectAllowance, type ConnectAllowance } from '@/lib/apps/slots'
import { subscriberTrialOpen } from '@/lib/apps/slots-sync'
import { SLOT_SUBSCRIPTION_COLUMNS, slotQuantity, slotSubscriptionId } from '@/lib/apps/stripe-slots'
import { appDefinition } from '@/lib/apps/registry'
import { SLOT_HOLDING_STATUSES, type AppSlug } from '@/lib/apps/types'
import { isMachineEntitled, isSubscriptionEntitled } from '@/ee/lib/billing/entitlement'
import { arePaidAppsOffered, isLifetimePlan, isOrganizationPlan } from '@/ee/lib/billing/plans'
import { stripe } from '@/ee/lib/billing/stripe'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

// What a workspace may do with the accounts of a paid app: its plan, its slots subscription on Stripe,
// or the accounts its organization gave it, and the accounts it already holds.

type Client = SupabaseClient<Database>

export type SlotState = {
    workspaceId: number
    subscription: Stripe.Subscription | null
    // May connect accounts at all: a plan that runs, or the full lifetime plan.
    entitled: boolean
    lifetime: boolean
    // A lifetime workspace has never started a slots subscription: its first one comes with the trial.
    lifetimeTrialAvailable: boolean
    // Run by an organization, which gives it its accounts from its console and pays for them: no
    // Stripe of its own, no trial, nothing to buy.
    organization: boolean
    // What the workspace may connect: the quantity on its Stripe subscription, or for an organization's
    // workspace, the accounts its organization gave it.
    stripeSlots: number
    workspaceTrialing: boolean
    app: { slots: number; status: string; trial_ends_at: string | null; trial_settled_at: string | null } | null
    holding: { id: string; status: string; pause_reason: string | null }[]
    trialClaimed: boolean
    boxesArchived: boolean
    // A pause taken from the cancel flow: Stripe voids every invoice until it ends, a slot bought would be free.
    paused: boolean
    subscriptionStatus: string | null
}

export async function readSlotState(supabase: Client, workspaceId: number, slug: AppSlug): Promise<SlotState> {
    const [{ data: workspace }, { data: app }, { data: holding }, { data: claim }] = await Promise.all([
        selectMaybeSingle(supabase, 'workspaces', [...SLOT_SUBSCRIPTION_COLUMNS, 'subscription_status', 'boxes_archived_at', 'pause_ends_at'] as const, { id: workspaceId }),
        selectMaybeSingle(supabase, 'workspace_apps', ['slots', 'status', 'trial_ends_at', 'trial_settled_at'] as const, { workspace_id: workspaceId, app_slug: slug }),
        selectMany(supabase, 'app_connections', ['id', 'status', 'pause_reason'] as const, { workspace_id: workspaceId, app_slug: slug, status: [...SLOT_HOLDING_STATUSES] }),
        selectMaybeSingle(supabase, 'app_trial_claims', ['id'] as const, { workspace_id: workspaceId, app_slug: slug }),
    ])
    const machineEntitled = isMachineEntitled(workspace?.subscription_status)
    const held = {
        workspaceId,
        app: app ?? null,
        holding: holding ?? [],
        trialClaimed: !!claim,
        boxesArchived: !!workspace?.boxes_archived_at,
        paused: !!workspace?.pause_ends_at && Date.parse(workspace.pause_ends_at) > Date.now(),
        subscriptionStatus: workspace?.subscription_status ?? null,
    }
    if (isOrganizationPlan(workspace)) {
        return { ...held, subscription: null, entitled: machineEntitled, lifetime: false, lifetimeTrialAvailable: false, organization: true, stripeSlots: app?.slots ?? 0, workspaceTrialing: false }
    }
    const lifetime = isLifetimePlan(workspace)
    const subscriptionId = workspace ? slotSubscriptionId(workspace) : null
    const stored = subscriptionId ? await stripe.subscriptions.retrieve(subscriptionId) : null
    // A lifetime workspace whose slots subscription is over starts a new one through Checkout.
    const subscription = lifetime && stored && !isSubscriptionEntitled(stored.status) ? null : stored
    return {
        ...held,
        subscription,
        entitled: lifetime ? arePaidAppsOffered(workspace) && machineEntitled : !!subscription && machineEntitled,
        lifetime,
        lifetimeTrialAvailable: lifetime && !workspace?.stripe_addons_subscription_id,
        organization: false,
        stripeSlots: subscription ? slotQuantity(subscription, appDefinition(slug).addonKey) : 0,
        workspaceTrialing: subscription?.status === 'trialing',
    }
}

export function allowanceOf(state: SlotState, excludeConnectionId?: string): ConnectAllowance {
    return connectAllowance({
        workspaceTrialing: state.workspaceTrialing,
        stripeSlots: state.stripeSlots,
        liveConnections: state.holding.filter(connection => connection.id !== excludeConnectionId).length,
        subscriberTrialOpen: subscriberTrialOpen(state.app),
        // A lifetime workspace's free slot is the trial of its slots subscription, through Checkout. An
        // organization's workspace has no trial: an account taken on one would be paused at its end.
        subscriberTrialAvailable: !state.lifetime && !state.organization && !state.trialClaimed && !state.app?.trial_ends_at,
    })
}
