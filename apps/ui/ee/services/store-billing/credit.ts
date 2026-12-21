import 'server-only'

import type { Database } from '@/app/api/database.types'
import { storeCreditGrant, type StoreCreditProduct } from '@/ee/lib/billing/store/catalog'
import { storeCreditRef, type StoreConsumable } from '@/ee/lib/billing/store/consumable'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { storeProduct } from '@rerun/contracts'
import { findStorePurchase } from './options'

type PurchaseInsert = Database['public']['Tables']['store_purchases']['Insert']
type PurchaseUpdate = Database['public']['Tables']['store_purchases']['Update']

export type CreditGrantOutcome = 'granted' | 'linked_elsewhere'

// A pack bought in a store, granted once whoever reports it first, the app or the store's notification:
// the row ties the transaction to its workspace, grant_rerun_credit_purchase grants it once under the
// same key. A transaction another workspace already holds grants this one nothing.
export async function grantStoreCredit(workspaceId: number, product: StoreCreditProduct, consumable: StoreConsumable): Promise<CreditGrantOutcome> {
    const supabase = createServiceRoleClient()
    let holder = (await findStorePurchase(consumable.provider, consumable.transactionId))?.workspace_id ?? null
    if (holder === null) {
        const { error } = await supabase.from('store_purchases').insert<PurchaseInsert>({
            workspace_id: workspaceId,
            provider: consumable.provider,
            purchase_id: consumable.transactionId,
            product_id: product.id,
            kind: 'credit',
            environment: consumable.environment,
        })
        if (error && error.code !== '23505') throw new Error(`Could not record the store credit ${consumable.transactionId}: ${error.message}`)
        holder = error ? ((await findStorePurchase(consumable.provider, consumable.transactionId))?.workspace_id ?? workspaceId) : workspaceId
    }
    if (holder !== workspaceId) return 'linked_elsewhere'

    const { packs, micros } = storeCreditGrant(product)
    const { error } = await supabase.rpc('grant_rerun_credit_purchase', { p_workspace_id: workspaceId, p_stripe_ref: storeCreditRef(consumable), p_packs: packs, p_micros: micros })
    if (error) throw new Error(`Could not grant the Rerun credit bought in the store: ${error.message}`)
    return 'granted'
}

// A refunded pack: whatever of it is not spent yet is taken back, once, and the row says so. The
// product is read off the row when the store's notice does not name it (Google's voided purchases).
export async function revokeStoreCredit(consumable: Pick<StoreConsumable, 'provider' | 'transactionId'> & { productId?: string }): Promise<boolean> {
    const row = await findStorePurchase(consumable.provider, consumable.transactionId)
    const product = storeProduct(row?.product_id ?? consumable.productId ?? '')
    if (product?.kind !== 'credit') return false

    const supabase = createServiceRoleClient()
    const { error } = await supabase.rpc('revoke_rerun_credit_purchase', { p_stripe_ref: storeCreditRef(consumable), p_refunded_micros: storeCreditGrant(product).micros })
    if (error) throw new Error(`Could not take back the Rerun credit refunded by the store: ${error.message}`)
    if (row && !row.revoked_at) {
        const { error: stamp } = await supabase.from('store_purchases').update<PurchaseUpdate>({ revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', row.id)
        if (stamp) throw new Error(`Could not stamp the refund of store credit ${row.id}: ${stamp.message}`)
    }
    return true
}
