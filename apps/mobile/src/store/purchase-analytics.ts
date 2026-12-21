import { storeProduct, type StoreProductKind, type StoreProvider } from '@rerun/contracts'

import { track } from '@/lib/analytics'

// Where a purchase was offered: the three paywalls, the plan-less Home, a sheet opened by a need, the
// Subscription page.
export type PurchaseSurface = 'onboarding' | 'upgrade' | 'trial_ended' | 'no_plan' | 'sheet' | 'subscription'

type Base = { store: StoreProvider; surface: PurchaseSurface; productId: string }

const props = ({ store, surface, productId }: Base, kind?: StoreProductKind) => ({ provider: store, surface, product_id: productId, kind: kind ?? storeProduct(productId)?.kind ?? 'plan' })

export const purchaseAnalytics = {
    viewed: (store: StoreProvider, surface: PurchaseSurface) => track('paywall_viewed', { trigger: `app_${surface}`, variant: store }),
    started: (base: Base, trial: boolean) => track('store_purchase_started', { ...props(base), trial }),
    completed: (base: Base, kind: StoreProductKind) => track('store_purchase_completed', props(base, kind)),
    cancelled: (base: Base) => track('store_purchase_cancelled', props(base)),
    failed: (base: Base, reason: string) => track('store_purchase_failed', { ...props(base), reason: reason.slice(0, 80) }),
    restored: (store: StoreProvider, surface: PurchaseSurface, outcome: string) => track('store_purchase_restored', { provider: store, surface, outcome }),
}
