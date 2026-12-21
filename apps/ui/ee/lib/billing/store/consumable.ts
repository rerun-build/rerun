import type { StoreProvider } from '@rerun/contracts'

// A credit pack bought in a store, as the hub reads it: Apple's consumable transaction, Google's
// one-time product purchase.
export type StoreConsumable = {
    provider: StoreProvider
    // Apple's transactionId, Google's purchase token: one per pack bought.
    transactionId: string
    productId: string
    accountToken: string | null
    environment: string
    // The store has not taken the payment yet (Google Play's slow payment methods).
    pending: boolean
    // Refunded or cancelled by the store.
    revoked: boolean
}

// The key of the credit a store purchase granted, in rerun_credit_purchases beside Stripe's payment
// intents: granting it twice, from the app and from the store's notification, grants it once.
export function storeCreditRef({ provider, transactionId }: Pick<StoreConsumable, 'provider' | 'transactionId'>): string {
    return `${provider}:${transactionId}`
}
