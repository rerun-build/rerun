import 'server-only'

import type { Database } from '@/app/api/database.types'
import type { StoreOptionProduct } from '@/ee/lib/billing/store/catalog'
import { isStaleReading, type StoreSubscriptionState } from '@/ee/lib/billing/store/subscription-state'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { storeProduct, type StoreProvider, type StorePurchaseRefusal } from '@rerun/contracts'
import { applyStoreOptionEffects } from './effects'
import type { StoreApplyOutcome } from './plan'
import { loadStoreWorkspace, optionsRefusal, workspaceOfAccountToken, type StoreWorkspace } from './workspace'

type PurchaseRow = Database['public']['Tables']['store_purchases']['Row']
type PurchaseInsert = Database['public']['Tables']['store_purchases']['Insert']
type PurchaseUpdate = Database['public']['Tables']['store_purchases']['Update']

const PURCHASE_COLUMNS = ['id', 'workspace_id', 'purchase_id', 'product_id', 'kind', 'expires_at', 'cancel_at', 'revoked_at', 'updated_at', 'applied_at'] as const

export type StorePurchaseRecord = Pick<PurchaseRow, (typeof PURCHASE_COLUMNS)[number]>

export async function findStorePurchase(provider: StoreProvider, purchaseId: string): Promise<StorePurchaseRecord | null> {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'store_purchases', PURCHASE_COLUMNS, { provider, purchase_id: purchaseId })
    if (error) throw new Error(`Could not read the store purchase ${provider}:${purchaseId}: ${error.message}`)
    return data
}

// The row of an option, or of the subscription it replaces: Google mints a new purchase token for a
// change of level and names the old one.
async function findOptionRow(state: StoreSubscriptionState): Promise<StorePurchaseRecord | null> {
    const row = await findStorePurchase(state.provider, state.subscriptionId)
    if (row || !state.replacesSubscriptionId) return row
    return findStorePurchase(state.provider, state.replacesSubscriptionId)
}

function optionRuns(state: StoreSubscriptionState, now: Date): boolean {
    return !state.revoked && state.status !== 'canceled' && !!state.periodEnd && Date.parse(state.periodEnd) > now.getTime()
}

function rowRuns(row: StorePurchaseRecord | null, now: Date): boolean {
    return !!row && !row.revoked_at && !!row.expires_at && Date.parse(row.expires_at) > now.getTime()
}

// The app and the store report the same purchase, and the sweep reads a lapsed option again every
// hour: a reading the row already holds changes nothing, once its lapse has been applied (the row
// written after its end). An option that lapsed with no notice since still has its end to apply, and
// one whose effects failed after its row was written (applied_at behind updated_at) has them to apply.
function readsAsRow(row: StorePurchaseRecord, state: StoreSubscriptionState, now: Date): boolean {
    const instant = (value: string | null) => (value ? Date.parse(value) : null)
    const sameDates = instant(row.expires_at) === instant(state.periodEnd) && instant(row.cancel_at) === instant(state.cancelAt)
    const settled = rowRuns(row, now) || (!!row.expires_at && Date.parse(row.updated_at) >= Date.parse(row.expires_at))
    const applied = !!row.applied_at && Date.parse(row.applied_at) >= Date.parse(row.updated_at)
    return settled && applied && row.purchase_id === state.subscriptionId && row.product_id === state.productId && sameDates && !!row.revoked_at === state.revoked
}

// The option's row follows its subscription: the product moves with a change of level, the expiry with
// a renewal, the refund is stamped once.
async function writeOptionRow(workspaceId: number, product: StoreOptionProduct, state: StoreSubscriptionState, row: StorePurchaseRecord | null, now: Date): Promise<void> {
    const supabase = createServiceRoleClient()
    const values: PurchaseUpdate = {
        workspace_id: workspaceId,
        purchase_id: state.subscriptionId,
        product_id: state.productId,
        kind: product.kind,
        environment: state.environment,
        expires_at: state.periodEnd,
        cancel_at: state.cancelAt,
        revoked_at: state.revoked ? (row?.revoked_at ?? now.toISOString()) : null,
        updated_at: now.toISOString(),
    }
    if (row) {
        const { error } = await supabase.from('store_purchases').update<PurchaseUpdate>(values).eq('id', row.id)
        if (error) throw new Error(`Could not update the store option ${row.id}: ${error.message}`)
        return
    }
    const insert: PurchaseInsert = { ...values, workspace_id: workspaceId, provider: state.provider, purchase_id: state.subscriptionId, product_id: state.productId, kind: product.kind, environment: state.environment }
    const { error } = await supabase.from('store_purchases').insert<PurchaseInsert>(insert)
    // The app and the store's notification raced: the row the other one wrote takes this reading.
    if (error?.code === '23505') {
        const { error: retry } = await supabase.from('store_purchases').update<PurchaseUpdate>(values).eq('provider', state.provider).eq('purchase_id', state.subscriptionId)
        if (retry) throw new Error(`Could not update the store option ${state.subscriptionId}: ${retry.message}`)
        return
    }
    if (error) throw new Error(`Could not record the store option ${state.subscriptionId}: ${error.message}`)
}

// Writes a reading of an option, then what it changes: the accounts of its app or the machine. Returns
// whether the option runs once applied. A stale reading writes nothing.
async function applyOptionState(workspace: StoreWorkspace, product: StoreOptionProduct, state: StoreSubscriptionState, row: StorePurchaseRecord | null, now: Date): Promise<boolean> {
    if (row && (isStaleReading({ subscriptionId: row.purchase_id, periodEnd: row.expires_at, revoked: !!row.revoked_at }, state) || readsAsRow(row, state, now))) return rowRuns(row, now)
    await writeOptionRow(workspace.id, product, state, row, now)
    const runs = optionRuns(state, now)
    const previous = row ? storeProduct(row.product_id) : null
    const ended = !runs || (!!previous && previous.id !== product.id)
    await applyStoreOptionEffects(workspace, product.kind, { ended }, now)
    const { error } = await createServiceRoleClient().from('store_purchases').update<PurchaseUpdate>({ applied_at: now.toISOString() }).eq('provider', state.provider).eq('purchase_id', state.subscriptionId)
    if (error) throw new Error(`Could not stamp the store option ${state.subscriptionId} as applied: ${error.message}`)
    return runs
}

// The workspace an option belongs to: the one its row names, else the one whose token the purchase
// carries. Apple keeps the originalTransactionId of a group for an Apple account, so an option that
// lapsed and is bought again from another workspace's screen moves to that workspace.
async function optionHolder(row: StorePurchaseRecord | null, state: StoreSubscriptionState, now: Date): Promise<StoreWorkspace | null> {
    const byToken = await workspaceOfAccountToken(state.accountToken)
    if (!row) return byToken
    if (byToken && byToken.id !== row.workspace_id && !rowRuns(row, now)) return byToken
    return loadStoreWorkspace({ id: row.workspace_id })
}

// The row as the workspace taking it over writes it: nothing of it is applied there yet.
function movedTo(row: StorePurchaseRecord | null, workspace: StoreWorkspace): StorePurchaseRecord | null {
    return row && row.workspace_id !== workspace.id ? { ...row, workspace_id: workspace.id, applied_at: null } : row
}

export type OptionPurchaseOutcome = { ok: true } | { ok: false; reason: StorePurchaseRefusal; applied?: boolean }

// An option the app sent: tied to the workspace that already holds it, else to the one whose token the
// purchase carries, else to the caller's. Refused on a workspace without a plan, and once over.
export async function recordOptionPurchase(workspaceId: number, product: StoreOptionProduct, state: StoreSubscriptionState, now: Date): Promise<OptionPurchaseOutcome> {
    const found = await findOptionRow(state)
    const holder = await optionHolder(found, state, now)
    // A row that moves to another workspace is that workspace's new option.
    const row = found && holder && found.workspace_id !== holder.id ? null : found
    if (holder && holder.id !== workspaceId) {
        // Turned away there: the caller hears why, and the store is not told it was delivered.
        const refusal = row ? null : optionsRefusal(holder, product.kind)
        if (refusal) return { ok: false, reason: refusal }
        await applyOptionState(holder, product, state, movedTo(found, holder), now)
        return { ok: false, reason: 'linked_elsewhere', applied: true }
    }

    const workspace = holder ?? (await loadStoreWorkspace({ id: workspaceId }))
    if (!workspace) return { ok: false, reason: 'not_sold' }
    if (!row) {
        const refusal = optionsRefusal(workspace, product.kind)
        if (refusal) return { ok: false, reason: refusal }
        if (!optionRuns(state, now)) return { ok: false, reason: 'expired' }
    }
    return (await applyOptionState(workspace, product, state, movedTo(found, workspace), now)) ? { ok: true } : { ok: false, reason: 'expired' }
}

// The store's notification or the sweep's reading of an option.
export async function applyStoreOption(product: StoreOptionProduct, state: StoreSubscriptionState, now = new Date()): Promise<StoreApplyOutcome> {
    const found = await findOptionRow(state)
    const workspace = await optionHolder(found, state, now)
    if (!workspace) return 'unknown'
    const moved = !!found && found.workspace_id !== workspace.id
    if ((!found || moved) && optionsRefusal(workspace, product.kind)) return 'conflict'
    await applyOptionState(workspace, product, state, movedTo(found, workspace), now)
    return 'applied'
}
