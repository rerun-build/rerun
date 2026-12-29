import { appleIapConfig } from '@/ee/lib/billing/apple/config'
import { googlePlayConfig } from '@/ee/lib/billing/google/config'
import { MICROS_PER_USD } from '@/ee/lib/billing/plans'
import { BILLING_ENABLED } from '@rerun/cloud/billing'
import { CREDITS_PER_PACK, CREDIT_USD_PER_PACK, STORE_PRODUCTS, storeProduct, type BillingInterval, type StoreProduct, type StoreProductKind, type StoreProvider } from '@rerun/contracts'

// What the stores sell and what each product grants. The ids, levels and credits are the contract's
// catalogue (STORE_PRODUCTS), the prices the store's own, read on the phone.

// This deployment sells through this store: Rerun Cloud's billing, and the store's settings.
export function storeSells(provider: StoreProvider): boolean {
    if (!BILLING_ENABLED) return false
    return provider === 'apple' ? !!appleIapConfig() : !!googlePlayConfig()
}

export type StorePlanProduct = Extract<StoreProduct, { kind: 'plan' }>
export type StoreCreditProduct = Extract<StoreProduct, { kind: 'credit' }>
export type StoreOptionProduct = Exclude<StoreProduct, StorePlanProduct | StoreCreditProduct>

export function isStoreOption(product: StoreProduct): product is StoreOptionProduct {
    return product.kind !== 'plan' && product.kind !== 'credit'
}

// Slack Pro and Telegram Pro are becoming free: the stores hold no product for them.
const UNSOLD_KINDS: ReadonlySet<StoreProductKind> = new Set(['slack_slot', 'telegram_slot'])

// The ids the app asks its store for: the plan's only when it may be bought.
export function storeProductIds({ withPlan }: { withPlan: boolean }): string[] {
    return STORE_PRODUCTS.filter(product => !UNSOLD_KINDS.has(product.kind) && (withPlan || product.kind !== 'plan')).map(product => product.id)
}

export function storePlanInterval(productId: string | null | undefined): BillingInterval | null {
    const product = productId ? storeProduct(productId) : null
    return product?.kind === 'plan' ? product.interval : null
}

// A pack of the store grants what the same number of packs grants on the web, into the top-up no
// renewal resets.
export function storeCreditGrant(product: StoreCreditProduct): { packs: number; micros: number } {
    const packs = product.credits / CREDITS_PER_PACK
    return { packs, micros: packs * CREDIT_USD_PER_PACK * MICROS_PER_USD }
}
