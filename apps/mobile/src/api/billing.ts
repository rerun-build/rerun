import { mobileApi, STOREFRONT_HEADER, type StoreBilling, type StorePurchaseRequest, type StorePurchaseResult, type StoreWebCheckout } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

// The storefront goes with every billing call: the hub only offers the web's checkout to a phone whose
// store answers for the United States.
const storefrontHeaders = (storefront: string | null) => (storefront ? { [STOREFRONT_HEADER]: storefront } : undefined)

export async function fetchStoreBilling(caller: Caller, storefront: string | null): Promise<StoreBilling> {
    return hub(mobileApi.getStoreBilling, { ...caller, headers: storefrontHeaders(storefront) })
}

// A transaction the store handed the app, for the hub to verify with the store and apply.
export async function sendStorePurchase(caller: Caller, request: StorePurchaseRequest, storefront: string | null): Promise<StorePurchaseResult> {
    return hub(mobileApi.postStorePurchase, { ...caller, body: request, headers: storefrontHeaders(storefront) })
}

export async function fetchStoreWebCheckout(caller: Caller, target: 'plan' | 'credit', storefront: string | null): Promise<StoreWebCheckout> {
    return hub(mobileApi.getStoreWebCheckout, { ...caller, query: { target }, headers: storefrontHeaders(storefront) })
}
