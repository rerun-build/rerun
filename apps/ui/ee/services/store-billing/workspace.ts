import 'server-only'

import type { Database } from '@/app/api/database.types'
import { ENTITLED_STATUSES, isSubscriptionEntitled } from '@/ee/lib/billing/entitlement'
import { arePaidAppsOffered, isLifetimePlan, isOrganizationPlan } from '@/ee/lib/billing/plans'
import { isStoreOption, type StoreCreditProduct, type StoreOptionProduct } from '@/ee/lib/billing/store/catalog'
import { STORE_WORKSPACE_COLUMNS, type StoreSubscriptionState } from '@/ee/lib/billing/store/subscription-state'
import { isStoreSlotKind } from '@/lib/apps/slots-store'
import { randomUuid } from '@/lib/random-uuid'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle, selectSingle } from '@/supabase/supabase-helpers'
import { isStoreProvider, type StoreOfferUnavailableReason, type StoreProvider, type StorePurchaseRefusal } from '@rerun/contracts'

type WorkspaceRow = Database['public']['Tables']['workspaces']['Row']
type WorkspaceUpdate = Database['public']['Tables']['workspaces']['Update']

export type StoreWorkspace = Pick<WorkspaceRow, (typeof STORE_WORKSPACE_COLUMNS)[number]>

export async function loadStoreWorkspace(filter: { id: number } | { store_subscription_id: string } | { store_account_token: string }): Promise<StoreWorkspace | null> {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'workspaces', STORE_WORKSPACE_COLUMNS, filter)
    if (error) throw new Error(`Could not read a store workspace: ${error.message}`)
    return data
}

export async function workspaceOfAccountToken(accountToken: string | null): Promise<StoreWorkspace | null> {
    return accountToken ? loadStoreWorkspace({ store_account_token: accountToken.toLowerCase() }) : null
}

// The workspace a plan subscription belongs to: the one already holding it or the subscription it
// replaces, else the one whose token the app handed to the purchase. Apple keeps the
// originalTransactionId of a group for an Apple account: a plan that lapsed on one workspace and is
// bought again from another one's screen carries that one's token, and goes there.
export async function workspaceOfPlan(state: StoreSubscriptionState): Promise<StoreWorkspace | null> {
    const byToken = await workspaceOfAccountToken(state.accountToken)
    const holder = await loadStoreWorkspace({ store_subscription_id: state.subscriptionId })
    if (holder && (!byToken || byToken.id === holder.id || isSubscriptionEntitled(holder.subscription_status))) return holder
    if (!holder && state.replacesSubscriptionId) {
        const previous = await loadStoreWorkspace({ store_subscription_id: state.replacesSubscriptionId })
        if (previous) return previous
    }
    return byToken ?? holder
}

// The subscription moves off the workspace where it lapsed, so the one buying it again may hold it
// (one workspace per store subscription). A workspace it still runs on keeps it.
export async function releaseLapsedPlan(subscriptionId: string, workspaceId: number): Promise<void> {
    const { error } = await createServiceRoleClient()
        .from('workspaces')
        .update<WorkspaceUpdate>({ store_subscription_id: null })
        .eq('store_subscription_id', subscriptionId)
        .neq('id', workspaceId)
        .not('subscription_status', 'in', `(${[...ENTITLED_STATUSES].join(',')})`)
    if (error) throw new Error(`Could not release the store subscription ${subscriptionId}: ${error.message}`)
}

function isManaged(workspace: StoreWorkspace): boolean {
    return isManagedWorkspace(workspace) || isOrganizationPlan(workspace)
}

// Whether this store subscription may bill the plan, or something else already does: a Stripe plan in
// force (refuseSecondPlanSubscription's rule, the other way round), the other store, or another plan
// of the same store. A workspace whose plan has ended takes any of them.
export function planConflict(workspace: StoreWorkspace, provider: StoreProvider, subscription: Pick<StoreSubscriptionState, 'subscriptionId' | 'replacesSubscriptionId'> | null): Extract<StorePurchaseRefusal, 'billed_on_web' | 'other_store'> | null {
    if (!isSubscriptionEntitled(workspace.subscription_status)) return null
    const sameSubscription = !subscription || workspace.store_subscription_id === subscription.subscriptionId || (!!subscription.replacesSubscriptionId && workspace.store_subscription_id === subscription.replacesSubscriptionId)
    if (workspace.billing_provider === provider && sameSubscription) return null
    // The other store, or another subscription of this one (bought from another Apple or Google account).
    if (isStoreProvider(workspace.billing_provider)) return 'other_store'
    return 'billed_on_web'
}

// A workspace with no plan to buy at all, whoever the buyer.
export function planUnavailable(workspace: StoreWorkspace): Extract<StoreOfferUnavailableReason, 'sandbox' | 'lifetime_plan' | 'managed'> | null {
    if (isManaged(workspace)) return 'managed'
    if (workspace.is_sandbox) return 'sandbox'
    if (isLifetimePlan(workspace)) return 'lifetime_plan'
    return null
}

// The options run on a plan, whoever bills it: refused without one. A lifetime workspace buys the accounts
// of its paid apps here and its machine and storage on the web, an organization's gets them all from its
// organization.
export function optionsRefusal(workspace: StoreWorkspace, kind: StoreOptionProduct['kind']): Extract<StorePurchaseRefusal, 'not_sold' | 'expired'> | null {
    if (isManaged(workspace) || workspace.is_sandbox) return 'not_sold'
    if (isLifetimePlan(workspace) && !(isStoreSlotKind(kind) && arePaidAppsOffered(workspace))) return 'not_sold'
    return isSubscriptionEntitled(workspace.subscription_status) ? null : 'expired'
}

// The credit an organization hands out is its own.
export function creditRefusal(workspace: StoreWorkspace): Extract<StorePurchaseRefusal, 'not_sold'> | null {
    return isManaged(workspace) || workspace.is_sandbox ? 'not_sold' : null
}

// What the purchase of a product would be refused for. The app is only offered what passes: the store has
// already charged by the time a purchase reaches the hub.
export function productRefusal(workspace: StoreWorkspace, product: StoreCreditProduct | StoreOptionProduct): Extract<StorePurchaseRefusal, 'not_sold' | 'expired'> | null {
    return isStoreOption(product) ? optionsRefusal(workspace, product.kind) : creditRefusal(workspace)
}

// Minted on the first visit of an admin and kept: every purchase from this workspace carries it,
// whoever the admin and whichever phone. Only written where none is set yet, so two first visits at
// once agree on the same token.
export async function mintAccountToken(workspaceId: number): Promise<string> {
    const supabase = createServiceRoleClient()
    const { error } = await supabase.from('workspaces').update<WorkspaceUpdate>({ store_account_token: randomUuid() }).eq('id', workspaceId).is('store_account_token', null)
    if (error) throw new Error(`Could not mint the store account token of workspace ${workspaceId}: ${error.message}`)
    const { data } = await selectSingle(supabase, 'workspaces', ['store_account_token'] as const, { id: workspaceId })
    if (!data?.store_account_token) throw new Error(`No store account token on workspace ${workspaceId}`)
    return data.store_account_token
}
