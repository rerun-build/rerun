import { storeProduct, type StoreBilling, type StoreProductKind } from '@rerun/contracts'
import { router } from 'expo-router'

import { fetchStoreBilling } from '@/api/billing'
import { useCaller } from '@/auth/useCaller'
import { useHub } from '@/data/hub-store'

import { storefrontCountry } from './index'
import { sheetSellsMore } from './offers'

const storeBillingKey = (workspaceId: number) => `store-billing:${workspaceId}`

// What the app may sell the workspace through its store, shared by every screen that sells. Null
// while the hub answers, and for good on a hub older than the store's sale (its 404).
// `failed`: the hub did not answer and nothing read before stands in for it.
export function useStoreBilling(): { billing: StoreBilling | null; failed: boolean; reload: () => Promise<StoreBilling | null> } {
    const caller = useCaller()
    const { value, failed, reload } = useHub(caller ? storeBillingKey(caller.workspaceId) : null, async () => fetchStoreBilling(caller!, await storefrontCountry()))
    return { billing: value, failed: failed && !value, reload }
}

// The store sells to this build and the caller may buy: an admin of a workspace with something to buy.
export function sellsHere(billing: StoreBilling | null): billing is StoreBilling & { accountToken: string } {
    return Boolean(billing?.sold && billing.accountToken)
}

export function sellsKind(billing: StoreBilling | null, kind: StoreProductKind): boolean {
    return sellsHere(billing) && billing.productIds.some(id => storeProduct(id)?.kind === kind)
}

type PurchaseSheetKind = 'credit' | 'machine' | 'storage'

const SHEET_PRODUCT: Record<PurchaseSheetKind, StoreProductKind> = { credit: 'credit', machine: 'machine', storage: 'storage' }

// The purchase sheet a need opens (credit used up, a full machine, a disk filling up), or null where
// the store does not sell it here: the screen then shows what it showed before the app sold.
export function usePurchaseSheet(kind: PurchaseSheetKind): (() => void) | null {
    const { billing } = useStoreBilling()
    if (!billing || !sellsKind(billing, SHEET_PRODUCT[kind]) || !sheetSellsMore({ kind }, billing)) return null
    return () => router.push({ pathname: '/purchase', params: { kind, reason: '1' } })
}

// The plan can be bought from here: the upgrade paywall, or null.
export function useUpgrade(context: 'upgrade' | 'trial-ended' = 'upgrade'): (() => void) | null {
    const { billing } = useStoreBilling()
    if (!sellsHere(billing) || billing.plan.offer === 'none') return null
    return () => router.push({ pathname: '/paywall', params: { context } })
}
