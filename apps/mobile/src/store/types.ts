import type { StoreProvider, StorePurchaseRequest } from '@rerun/contracts'

// One product as the store sells it on this phone. `displayPrice` is the store's own text, in the
// account's currency; `amount` and `currency` are the same price as a number, for the figures the
// screens derive (the yearly plan per month), null when the store gives none. `trialDays` is the free
// introductory period this account still has, if any. Android also needs the offer to buy (the base
// plan, or its free days).
export type StoreItem = {
    productId: string
    displayPrice: string
    amount: number | null
    currency: string | null
    trialDays: number | null
    offerToken: string | null
}

// A purchase the store reports, ready for the hub: `finish` closes it in the store (StoreKit's
// finishTransaction, Google's acknowledgement or consumption) once the hub has it.
export type StoreTransaction = {
    productId: string
    request: StorePurchaseRequest
    finish: () => Promise<void>
}

export type StorefrontEvents = {
    onTransaction: (transaction: StoreTransaction) => void
    // The payment waits on the bank or on a parent (Ask to Buy, cash): nothing is granted yet.
    onPending: (productId: string | null) => void
    onCancelled: (productId: string | null) => void
    onError: (message: string, productId: string | null) => void
}

// The store the app was installed from, behind one interface: the screens never know which one.
export interface Storefront {
    provider: StoreProvider
    // Resolves to the function that disconnects.
    connect(events: StorefrontEvents): Promise<() => void>
    // The products among `productIds` the store sells, by id. `trialEligible`: Rerun's own rule, one
    // trial per workspace, which picks the offer on Google Play (Apple decides per Apple Account).
    products(productIds: string[], options: { trialEligible: boolean }): Promise<Record<string, StoreItem>>
    // The country the store answers for, ISO 3166-1 alpha-3 (`USA`), null when it cannot say.
    storefront(): Promise<string | null>
    // Opens the store's sheet: the outcome arrives through the events.
    buy(item: StoreItem, accountToken: string): Promise<void>
    // Every purchase this store account still holds (active subscriptions, unfinished transactions).
    restore(): Promise<StoreTransaction[]>
    // The store's own page of the account's subscriptions, the one place a store subscription is
    // changed or cancelled.
    manage(productId?: string): Promise<void>
}
