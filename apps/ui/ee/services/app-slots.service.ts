import 'server-only'
import type Stripe from 'stripe'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { connectAllowance, type ConnectAllowance } from '@/lib/apps/slots'
import { subscriberTrialOpen } from '@/lib/apps/slots-sync'
import { SLOT_SUBSCRIPTION_COLUMNS, slotQuantity, slotSubscriptionId } from '@/lib/apps/stripe-slots'
import { activeStoreOptions, storeSlotsOfAddon } from '@/lib/apps/slots-store'
import { APP_ADDON_KEYS, SLOT_HOLDING_STATUSES } from '@/lib/apps/types'
import { isMachineEntitled, isSubscriptionEntitled } from '@/ee/lib/billing/entitlement'
import { isStoreBilled } from '@/ee/lib/billing/ownership'
import { arePaidAppsOffered, isLifetimePlan, isOrganizationPlan } from '@/ee/lib/billing/plans'
import { intervalOfItems, stripe } from '@/ee/lib/billing/stripe'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { addonPriceCents, currencyOf, isStoreProvider, SLOT_APP_SLUGS, type SlotAppSlug, type StoreProvider } from '@rerun/contracts'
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
    // The accounts bought in the mobile app's store, whoever bills the plan.
    storeSlots: number
    // The plan is billed by that store: no Stripe subscription to put a slot or a trial on.
    storeBilled: boolean
    storeProvider: StoreProvider | null
    workspaceTrialing: boolean
    app: { slots: number; status: string; trial_ends_at: string | null; trial_settled_at: string | null } | null
    holding: { id: string; status: string; pause_reason: string | null; ask_before_posting: boolean }[]
    trialClaimed: boolean
    boxesArchived: boolean
    // A pause taken from the cancel flow: Stripe voids every invoice until it ends, a slot bought would be free.
    paused: boolean
    subscriptionStatus: string | null
}

export async function readSlotState(supabase: Client, workspaceId: number, slug: SlotAppSlug): Promise<SlotState> {
    const [{ data: workspace }, { data: app }, { data: holding }, { data: claim }, storeOptions] = await Promise.all([
        selectMaybeSingle(supabase, 'workspaces', [...SLOT_SUBSCRIPTION_COLUMNS, 'subscription_status', 'boxes_archived_at', 'asleep_at', 'pause_ends_at', 'billing_provider'] as const, { id: workspaceId }),
        selectMaybeSingle(supabase, 'workspace_apps', ['slots', 'status', 'trial_ends_at', 'trial_settled_at'] as const, { workspace_id: workspaceId, app_slug: slug }),
        selectMany(supabase, 'app_connections', ['id', 'status', 'pause_reason', 'ask_before_posting'] as const, { workspace_id: workspaceId, app_slug: slug, status: [...SLOT_HOLDING_STATUSES] }),
        selectMaybeSingle(supabase, 'app_trial_claims', ['id'] as const, { workspace_id: workspaceId, app_slug: slug }),
        activeStoreOptions(createServiceRoleClient(), workspaceId, new Date()),
    ])
    const machineEntitled = isMachineEntitled(workspace?.subscription_status)
    const storeBilled = isStoreBilled(workspace)
    const billingProvider = workspace?.billing_provider ?? null
    const held = {
        workspaceId,
        app: app ?? null,
        holding: holding ?? [],
        trialClaimed: !!claim,
        boxesArchived: !!workspace?.boxes_archived_at && !workspace.asleep_at,
        paused: !!workspace?.pause_ends_at && Date.parse(workspace.pause_ends_at) > Date.now(),
        subscriptionStatus: workspace?.subscription_status ?? null,
        storeSlots: storeSlotsOfAddon(storeOptions, APP_ADDON_KEYS[slug]),
        storeBilled,
        storeProvider: storeBilled && isStoreProvider(billingProvider) ? billingProvider : null,
    }
    if (isOrganizationPlan(workspace)) {
        return { ...held, subscription: null, entitled: machineEntitled, lifetime: false, lifetimeTrialAvailable: false, organization: true, stripeSlots: app?.slots ?? 0, workspaceTrialing: false }
    }
    const lifetime = isLifetimePlan(workspace)
    // A store-billed workspace may still name the Stripe subscription it left: its items are over.
    const subscriptionId = workspace && !storeBilled ? slotSubscriptionId(workspace) : null
    const stored = subscriptionId ? await stripe.subscriptions.retrieve(subscriptionId) : null
    // A lifetime workspace whose slots subscription is over starts a new one through Checkout.
    const subscription = lifetime && stored && !isSubscriptionEntitled(stored.status) ? null : stored
    return {
        ...held,
        subscription,
        entitled: lifetime ? arePaidAppsOffered(workspace) && machineEntitled : (!!subscription || storeBilled) && machineEntitled,
        lifetime,
        lifetimeTrialAvailable: lifetime && !workspace?.stripe_addons_subscription_id,
        organization: false,
        stripeSlots: subscription ? slotQuantity(subscription, APP_ADDON_KEYS[slug]) : 0,
        workspaceTrialing: subscription?.status === 'trialing',
    }
}

export function allowanceOf(state: SlotState, excludeConnectionId?: string): ConnectAllowance {
    return connectAllowance({
        workspaceTrialing: state.workspaceTrialing,
        stripeSlots: state.stripeSlots + state.storeSlots,
        liveConnections: state.holding.filter(connection => connection.id !== excludeConnectionId).length,
        subscriberTrialOpen: subscriberTrialOpen(state.app),
        // A lifetime workspace's free slot is the trial of its slots subscription, through Checkout. An
        // organization's workspace has no trial: an account taken on one would be paused at its end.
        // A store-billed workspace has no Stripe subscription for the trial to turn into a paid slot.
        subscriberTrialAvailable: !state.lifetime && !state.organization && !state.storeBilled && !state.trialClaimed && !state.app?.trial_ends_at,
    })
}

// The slots subscription a lifetime workspace had set to end, when the account being connected needs it
// to run on: the slots bought in the mobile app's store cover the accounts first, and what they cover
// must not bill the web slot given back again. The account counts once, whether its row is open yet or not:
// left out, it answers for the next account.
export function slotsToKeep(state: SlotState, connectionId?: string): Stripe.Subscription | null {
    if (!state.lifetime || !state.subscription?.cancel_at_period_end) return null
    const otherAccounts = state.holding.filter(connection => connection.id !== connectionId).length
    return otherAccounts + 1 > state.storeSlots ? state.subscription : null
}

// What the next account of `slug` puts back on the bill: every slot the subscription carries, plus the one
// a trial adds for the account. A machine size or storage given back on it stays given back.
export function resumedSlots(state: SlotState, slug: SlotAppSlug): { slots: number; priceCents: number } | null {
    const subscription = slotsToKeep(state)
    if (!subscription) return null
    const interval = intervalOfItems(subscription.items.data)
    const currency = currencyOf(subscription.currency)
    const added = allowanceOf(state) === 'workspace_trial_slot' ? slug : null
    const resumed = { slots: 0, priceCents: 0 }
    for (const app of SLOT_APP_SLUGS) {
        const slots = slotQuantity(subscription, APP_ADDON_KEYS[app]) + (app === added ? 1 : 0)
        resumed.slots += slots
        resumed.priceCents += slots * addonPriceCents(APP_ADDON_KEYS[app], interval, currency)
    }
    return resumed.slots > 0 ? resumed : null
}
