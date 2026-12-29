// No 'server-only': the slot sync runs from Trigger.dev too.
import type { SupabaseClient } from '@supabase/supabase-js'
import { STORE_SLOT_KINDS, storeProduct, type AddonKey, type StoreProduct, type StoreProductKind, type StoreSlotKind } from '@rerun/contracts'
import type { Database } from '@/app/api/database.types'
import { selectMany } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>

const OPTION_KINDS = [...STORE_SLOT_KINDS, 'machine', 'storage'] as const

export function isStoreSlotKind(kind: StoreProductKind): kind is StoreSlotKind {
    return (STORE_SLOT_KINDS as readonly StoreProductKind[]).includes(kind)
}

// The options a workspace holds through the mobile app's store (App Store, Google Play), whoever
// bills its plan: a row of store_purchases still in its period and never refunded. A self-hosted
// install has none. Read with a service role client: the table has no policy for anyone else.
export async function activeStoreOptions(supabase: Client, workspaceId: number, now: Date): Promise<StoreProduct[]> {
    const { data, error } = await selectMany(supabase, 'store_purchases', ['product_id', 'expires_at'] as const, { workspace_id: workspaceId, kind: [...OPTION_KINDS], revoked_at: { isNull: true } })
    if (error) throw new Error(`Could not read the store options of workspace ${workspaceId}: ${error.message}`)
    return (data ?? []).flatMap(row => {
        if (!row.expires_at || Date.parse(row.expires_at) <= now.getTime()) return []
        const product = storeProduct(row.product_id)
        return product ? [product] : []
    })
}

// A level of a slot group is that many accounts.
export function storeSlotsOf(products: readonly StoreProduct[]): Record<StoreSlotKind, number> {
    const slots: Record<StoreSlotKind, number> = { linkedin_slot: 0, whatsapp_slot: 0, slack_slot: 0, telegram_slot: 0 }
    for (const product of products) {
        if (product.kind === 'linkedin_slot' || product.kind === 'whatsapp_slot' || product.kind === 'slack_slot' || product.kind === 'telegram_slot') slots[product.kind] += product.level
    }
    return slots
}

// The store's accounts for one add-on of Stripe's: its slot kinds are named alike, storage is no slot.
export function storeSlotsOfAddon(products: readonly StoreProduct[], addonKey: AddonKey): number {
    return addonKey === 'storage_pack' ? 0 : storeSlotsOf(products)[addonKey]
}
