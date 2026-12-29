import 'server-only'

import type { Database } from '@/app/api/database.types'
import { isSubscriptionEntitled } from '@/ee/lib/billing/entitlement'
import { isStoreBilled } from '@/ee/lib/billing/ownership'
import type { MachineColumns } from '@/ee/lib/billing/plan-items'
import { INCLUDED_MACHINE_SIZE, ZERO_QUANTITIES, type AddonQuantities, type MachineSize } from '@/ee/lib/billing/plans'
import { storeOptionMachineColumns, storeOptionTotals, withStoreOptions } from '@/ee/lib/billing/store/options'
import { machineOfItems, quantitiesFromItems, stripe } from '@/ee/lib/billing/stripe'
import { isStoreSlotKind } from '@/lib/apps/slots-store'
import { syncWorkspaceAppSlots } from '@/lib/apps/slots-sync'
import { slotSubscriptionId } from '@/lib/apps/stripe-slots'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { applyMachineSize } from '@rerun/cloud/engines'
import type { StoreProductKind } from '@rerun/contracts'
import type { StoreWorkspace } from './workspace'

type WorkspaceUpdate = Database['public']['Tables']['workspaces']['Update']

type StripeOptions = { quantities: AddonQuantities; machine: MachineSize }

const NO_STRIPE_OPTIONS: StripeOptions = { quantities: ZERO_QUANTITIES, machine: INCLUDED_MACHINE_SIZE }

// What Stripe bills the workspace beside its store options, read live: the slots, machine and
// storage of its plan subscription, or of the add-ons one of a lifetime workspace. None once that
// subscription is over, or when a store bills the plan.
async function stripeOptions(workspace: StoreWorkspace): Promise<StripeOptions> {
    const subscriptionId = isStoreBilled(workspace) ? null : slotSubscriptionId(workspace)
    if (!subscriptionId) return NO_STRIPE_OPTIONS
    const subscription = await stripe.subscriptions.retrieve(subscriptionId)
    if (!isSubscriptionEntitled(subscription.status)) return NO_STRIPE_OPTIONS
    const items = subscription.items?.data ?? []
    return { quantities: quantitiesFromItems(items).quantities, machine: machineOfItems(items).size }
}

async function storeMachineColumns(workspaceId: number, billed: StripeOptions, now: Date): Promise<MachineColumns> {
    const totals = await storeOptionTotals(createServiceRoleClient(), workspaceId, now)
    return withStoreOptions({ machine_size: billed.machine, storage_packs: billed.quantities.storage_pack }, billed.quantities.storage_pack, totals)
}

// The machine of a plan the store bills: the included one, and the store's options on top.
export function storePlanMachineColumns(workspaceId: number, now: Date): Promise<MachineColumns> {
    return storeMachineColumns(workspaceId, NO_STRIPE_OPTIONS, now)
}

// After an option of the store moved: the accounts of its app, or the machine. A purchase lands at once
// and takes back nothing; an option that ended, or changed level, is recomputed exactly.
export async function applyStoreOptionEffects(workspace: StoreWorkspace, kind: StoreProductKind, { ended }: { ended: boolean }, now: Date): Promise<void> {
    const supabase = createServiceRoleClient()
    const billed = await stripeOptions(workspace)
    if (isStoreSlotKind(kind)) {
        await syncWorkspaceAppSlots(supabase, workspace.id, billed.quantities, { periodAdvanced: ended })
        return
    }
    const columns = storeOptionMachineColumns(workspace, await storeMachineColumns(workspace.id, billed, now), { ended })
    const { error } = await supabase.from('workspaces').update<WorkspaceUpdate>(columns).eq('id', workspace.id)
    if (error) throw new Error(`Could not write the machine of workspace ${workspace.id}: ${error.message}`)
    await applyMachineSize(workspace.id)
}
