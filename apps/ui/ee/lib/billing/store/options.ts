import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import type { MachineColumns } from '@/ee/lib/billing/plan-items'
import { MAX_STORAGE_PACKS, largerMachineSize, parseMachineSize, type MachineSize } from '@/ee/lib/billing/plans'
import { activeStoreOptions, storeSlotsOf } from '@/lib/apps/slots-store'

export type StoreOptionTotals = {
    linkedinSlots: number
    whatsappSlots: number
    slackSlots: number
    telegramSlots: number
    // The largest machine bought in a store, null for none.
    machine: MachineSize | null
    storagePacks: number
}

// What the workspace holds through the stores, on top of whatever Stripe bills it.
export async function storeOptionTotals(supabase: SupabaseClient<Database>, workspaceId: number, now: Date): Promise<StoreOptionTotals> {
    const products = await activeStoreOptions(supabase, workspaceId, now)
    const slots = storeSlotsOf(products)
    let machine: MachineSize | null = null
    let storagePacks = 0
    for (const product of products) {
        if (product.kind === 'machine') machine = machine ? largerMachineSize(machine, product.size) : product.size
        if (product.kind === 'storage') storagePacks += product.level
    }
    return { linkedinSlots: slots.linkedin_slot, whatsappSlots: slots.whatsapp_slot, slackSlots: slots.slack_slot, telegramSlots: slots.telegram_slot, machine, storagePacks: Math.min(storagePacks, MAX_STORAGE_PACKS) }
}

// The machine columns once the store's options join Stripe's: the larger machine of the two, the
// storage packs of both up to the most a machine takes. `columns` is what Stripe's side wrote (held or
// not), `stripeStoragePacks` what Stripe bills now: the store's packs add to the latter, and a pack
// Stripe holds until its renewal stays held.
export function withStoreOptions(columns: MachineColumns, stripeStoragePacks: number, options: StoreOptionTotals): MachineColumns {
    return {
        machine_size: options.machine ? largerMachineSize(columns.machine_size, options.machine) : columns.machine_size,
        storage_packs: Math.max(columns.storage_packs, Math.min(stripeStoragePacks + options.storagePacks, MAX_STORAGE_PACKS)),
    }
}

// An option bought lands at once and takes back nothing the workspace already runs on: a smaller size
// Stripe holds until its renewal stays held. Only an option that ended recomputes the columns exactly.
export function storeOptionMachineColumns(existing: { machine_size: string; storage_packs: number }, derived: MachineColumns, { ended }: { ended: boolean }): MachineColumns {
    if (ended) return derived
    return { machine_size: largerMachineSize(parseMachineSize(existing.machine_size), derived.machine_size), storage_packs: Math.max(existing.storage_packs, derived.storage_packs) }
}
