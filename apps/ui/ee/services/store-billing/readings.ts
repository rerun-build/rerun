import 'server-only'

import { appleIapConfig, type AppleIapConfig } from '@/ee/lib/billing/apple/config'
import { appleConsumable, appleSubscriptionState } from '@/ee/lib/billing/apple/state'
import { verifyAppleRenewalInfo, verifyAppleTransaction, type AppleEnvironment, type AppleVerifierOptions } from '@/ee/lib/billing/apple/verify'
import { acknowledgeGoogleSubscription, consumeGoogleProduct, fetchGoogleProduct, fetchGoogleSubscription } from '@/ee/lib/billing/google/client'
import { googlePlayConfig, type GooglePlayConfig } from '@/ee/lib/billing/google/config'
import { googleConsumable, googleSubscriptionState, needsAcknowledgement, needsConsumption } from '@/ee/lib/billing/google/state'
import type { StoreCreditProduct, StoreOptionProduct, StorePlanProduct } from '@/ee/lib/billing/store/catalog'
import type { StoreConsumable } from '@/ee/lib/billing/store/consumable'
import type { StoreSubscriptionState } from '@/ee/lib/billing/store/subscription-state'
import { storeProduct, type StoreProduct, type StorePurchaseRequest } from '@rerun/contracts'
import { InvalidStorePurchaseError, UnknownStoreProductError } from './errors'

// What the app or the store sent, read with the store: the product it is for, its state (null for a
// subscription whose payment is still pending), and what to do once it is applied (Google wants every
// purchase acknowledged, every pack consumed).
export type StoreReading =
    | { kind: 'subscription'; product: StorePlanProduct | StoreOptionProduct; state: StoreSubscriptionState | null; afterApply: () => Promise<void> }
    | { kind: 'consumable'; product: StoreCreditProduct; consumable: StoreConsumable; afterApply: () => Promise<void> }

const NOTHING_AFTER = async () => {}

function productOf(productId: string | null | undefined): StoreProduct {
    const product = productId ? storeProduct(productId) : null
    if (!product) throw new UnknownStoreProductError(`A store purchase of a product this hub does not sell: ${productId ?? 'none'}`)
    return product
}

// A signed transaction and, when Apple sent one beside it, the signed renewal info, both verified.
export async function readAppleTransaction(config: AppleIapConfig, signedTransaction: string, signedRenewalInfo: string | null, now: Date, options?: AppleVerifierOptions): Promise<StoreReading> {
    let verified: { payload: Awaited<ReturnType<typeof verifyAppleTransaction>>['payload']; environment: AppleEnvironment }
    try {
        verified = await verifyAppleTransaction(config, signedTransaction, options)
    } catch (err) {
        throw new InvalidStorePurchaseError(`Apple transaction did not verify: ${err instanceof Error ? err.message : String(err)}`)
    }
    const product = productOf(verified.payload.productId)
    if (product.kind === 'credit') return { kind: 'consumable', product, consumable: appleConsumable(verified.payload, verified.environment), afterApply: NOTHING_AFTER }
    const renewal = signedRenewalInfo ? await verifyAppleRenewalInfo(config, verified.environment, signedRenewalInfo, options) : null
    return { kind: 'subscription', product, state: appleSubscriptionState(verified.payload, renewal, verified.environment, now), afterApply: NOTHING_AFTER }
}

export async function readGoogleSubscription(config: GooglePlayConfig, purchaseToken: string, now: Date, options: { revoked?: boolean } = {}): Promise<StoreReading> {
    const purchase = await fetchGoogleSubscription(config, purchaseToken)
    if (!purchase) throw new InvalidStorePurchaseError('Google Play does not know this purchase token')
    const product = productOf(purchase.lineItems?.[0]?.productId)
    if (product.kind === 'credit') throw new InvalidStorePurchaseError(`Google Play subscription for a credit pack: ${product.id}`)
    const afterApply = needsAcknowledgement(purchase) ? () => acknowledgeGoogleSubscription(config, purchaseToken, product.id) : NOTHING_AFTER
    return { kind: 'subscription', product, state: googleSubscriptionState(purchaseToken, purchase, now, options), afterApply }
}

export async function readGoogleProduct(config: GooglePlayConfig, productId: string, purchaseToken: string, options: { revoked?: boolean } = {}): Promise<StoreReading> {
    const product = productOf(productId)
    if (product.kind !== 'credit') throw new InvalidStorePurchaseError(`Google Play one-time purchase of a subscription: ${product.id}`)
    const purchase = await fetchGoogleProduct(config, productId, purchaseToken)
    if (!purchase) throw new InvalidStorePurchaseError('Google Play does not know this purchase token')
    const afterApply = needsConsumption(purchase) ? () => consumeGoogleProduct(config, productId, purchaseToken) : NOTHING_AFTER
    return { kind: 'consumable', product, consumable: googleConsumable(purchaseToken, productId, purchase, options), afterApply }
}

// A purchase or a restore the app sent. Google's names its product: a pack is read as a one-time
// product, anything else as a subscription, which must be of the product the app said.
export async function readStorePurchase(request: StorePurchaseRequest, now: Date): Promise<StoreReading> {
    if (request.store === 'apple') {
        const config = appleIapConfig()
        if (!config) throw new InvalidStorePurchaseError('The App Store is not configured')
        return readAppleTransaction(config, request.jws, null, now)
    }
    const config = googlePlayConfig()
    if (!config) throw new InvalidStorePurchaseError('Google Play is not configured')
    if (productOf(request.productId).kind === 'credit') return readGoogleProduct(config, request.productId, request.purchaseToken)
    const reading = await readGoogleSubscription(config, request.purchaseToken, now)
    if (reading.product.id !== request.productId) throw new InvalidStorePurchaseError(`Google Play purchase of ${reading.product.id}, sent as ${request.productId}`)
    return reading
}
