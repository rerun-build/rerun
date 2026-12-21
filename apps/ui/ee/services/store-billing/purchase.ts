import 'server-only'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { isSubscriptionEntitled } from '@/ee/lib/billing/entitlement'
import { refuseWithoutBilling } from '@/ee/lib/billing/selling'
import { isStoreOption, storeSells, type StoreCreditProduct } from '@/ee/lib/billing/store/catalog'
import type { StoreConsumable } from '@/ee/lib/billing/store/consumable'
import { storeGrantAllowed } from '@/ee/lib/billing/store/sandbox'
import type { StoreSubscriptionState } from '@/ee/lib/billing/store/subscription-state'
import type { StoreProduct, StoreProvider, StorePurchaseRefusal, StorePurchaseRequest, StorePurchaseResult } from '@rerun/contracts'
import { grantStoreCredit } from './credit'
import { ApiError } from '@/lib/api-error'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { startCardlessTrialFor } from '@/ee/services/billing/checkout'
import { InvalidStorePurchaseError, StoreSubscriptionTakenError, UnknownStoreProductError } from './errors'
import { recordOptionPurchase } from './options'
import { applyStorePlanState } from './plan'
import { readStorePurchase } from './readings'
import { creditRefusal, loadStoreWorkspace, planConflict, planUnavailable, workspaceOfAccountToken, workspaceOfPlan } from './workspace'

// `applied`: the purchase was applied to a workspace, the caller's or another one, so the store may
// be told it was delivered.
type Outcome = { ok: true } | { ok: false; reason: StorePurchaseRefusal; applied?: boolean }

// The plan: one payer at a time. Bought from another workspace (its token) or already running it,
// that workspace gets it and the caller hears `linked_elsewhere`.
async function recordPlanPurchase(workspaceId: number, state: StoreSubscriptionState, now: Date): Promise<Outcome> {
    // A lapsed subscription sent by the app (Restore purchases) gives nothing and takes nothing away: an
    // Apple transaction comes without its renewal info, so a billing retry still running reads as over.
    // The store's notifications and the sweep end a plan.
    if (state.status === 'canceled') return { ok: false, reason: 'expired' }

    const holder = await workspaceOfPlan(state)
    if (holder && holder.id !== workspaceId) {
        // Turned away there too: the caller hears why, and the store is not told it was delivered.
        const refusal = planUnavailable(holder) ? 'not_sold' : planConflict(holder, state.provider, state)
        if (refusal) return { ok: false, reason: refusal }
        await applyStorePlanState(holder, state, now)
        return { ok: false, reason: 'linked_elsewhere', applied: true }
    }

    const workspace = holder ?? (await loadStoreWorkspace({ id: workspaceId }))
    if (!workspace || planUnavailable(workspace)) return { ok: false, reason: 'not_sold' }
    const conflict = planConflict(workspace, state.provider, state)
    if (conflict) return { ok: false, reason: conflict }

    let status: string | null
    try {
        status = await applyStorePlanState(workspace, state, now)
    } catch (err) {
        if (err instanceof StoreSubscriptionTakenError) return { ok: false, reason: 'linked_elsewhere' }
        throw err
    }
    return isSubscriptionEntitled(status) ? { ok: true } : { ok: false, reason: 'expired' }
}

// A pack goes to the workspace whose token it carries, which is the caller's but for a purchase made
// from another workspace's screen.
async function recordCreditPurchase(workspaceId: number, product: StoreCreditProduct, consumable: StoreConsumable): Promise<Outcome> {
    if (consumable.pending) return { ok: false, reason: 'pending' }
    if (consumable.revoked) return { ok: false, reason: 'expired' }
    const owner = await workspaceOfAccountToken(consumable.accountToken)
    const workspace = owner ?? (await loadStoreWorkspace({ id: workspaceId }))
    if (!workspace) return { ok: false, reason: 'not_sold' }
    const refusal = creditRefusal(workspace)
    if (refusal) return { ok: false, reason: refusal }
    const granted = (await grantStoreCredit(workspace.id, product, consumable)) === 'granted'
    if (granted && workspace.id === workspaceId) return { ok: true }
    return { ok: false, reason: 'linked_elsewhere', applied: granted }
}

// A purchase nobody paid for (TestFlight, App Review) where it grants nothing (sandbox.ts): the plan's
// opens the trial without a card an older build starts, so a tester gets in behind the paywall and
// gets no more than that; the rest stays unsold.
async function unpaidPurchase(ctx: WorkspaceContext, product: StoreProduct, store: StoreProvider): Promise<StorePurchaseResult> {
    if (product.kind !== 'plan' || isManagedWorkspace(ctx.workspace)) return { ok: false, reason: 'not_sold' }
    const entitled = await startCardlessTrialFor(ctx.workspace.id, store === 'google' ? 'android' : 'ios', ctx.userEmail)
    return entitled ? { ok: true, productId: product.id, kind: 'plan' } : { ok: false, reason: 'not_sold' }
}

// POST /api/v1/billing/store/purchases, by an admin of the workspace. Verifies the transaction with
// the store, ties it to its workspace and applies it on the spot: the plan opens the onboarding's build
// on the turn that follows, without waiting for the store's notification, which repeats the same
// idempotent write when it lands. A refusal the app explains comes back as its reason; a transaction
// that does not verify is a 422, anything else a 500 the app retries with the same transaction.
export async function recordStorePurchase(ctx: WorkspaceContext, request: StorePurchaseRequest, now = new Date()): Promise<StorePurchaseResult> {
    refuseWithoutBilling()
    if (!storeSells(request.store)) return { ok: false, reason: 'not_sold' }
    let reading: Awaited<ReturnType<typeof readStorePurchase>>
    try {
        reading = await readStorePurchase(request, now)
    } catch (err) {
        if (err instanceof UnknownStoreProductError) return { ok: false, reason: 'unknown_product' }
        if (err instanceof InvalidStorePurchaseError) throw new ApiError(422, err.message)
        throw err
    }

    const environment = reading.kind === 'consumable' ? reading.consumable.environment : reading.state?.environment
    if (environment && !storeGrantAllowed(environment, ctx.workspace.id)) return unpaidPurchase(ctx, reading.product, request.store)

    let outcome: Outcome
    if (reading.kind === 'consumable') outcome = await recordCreditPurchase(ctx.workspace.id, reading.product, reading.consumable)
    else if (!reading.state) outcome = { ok: false, reason: 'pending' }
    else if (isStoreOption(reading.product)) outcome = await recordOptionPurchase(ctx.workspace.id, reading.product, reading.state, now)
    else outcome = await recordPlanPurchase(ctx.workspace.id, reading.state, now)

    if (outcome.ok || outcome.applied) await reading.afterApply()
    if (!outcome.ok) return { ok: false, reason: outcome.reason }
    return { ok: true, productId: reading.product.id, kind: reading.product.kind }
}
