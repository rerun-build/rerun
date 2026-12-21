import { isStoreSubscription, STORE_TRIAL_DAYS, storeProduct, type StoreProduct } from '@rerun/contracts'
import { Platform } from 'react-native'

import type { StoreItem, StoreTransaction, Storefront, StorefrontEvents } from './types'

// A store that sells without a store, for a development run against the local hub: `EXPO_PUBLIC_STORE=mock`.
// Every purchase it reports, on iOS and on Android alike, is what Xcode's local StoreKit testing signs
// (an `Xcode` transaction), which a local hub started with APPLE_IAP_ACCEPT_XCODE=1 takes for real.
// No production hub accepts it. `EXPO_PUBLIC_STOREFRONT` is the country it answers for (`USA` shows the
// web's checkout), `EXPO_PUBLIC_STORE_OUTCOME=fail|cancel` makes every purchase fail or be cancelled.
const MOCK_PURCHASE_DELAY_MS = 1200

const DAY_MS = 86_400_000

export type MockOutcome = 'buy' | 'fail' | 'cancel'

// What the products cost in dollars, as App Store Connect's price tiers would put them.
function priceUsd(product: StoreProduct): number {
    switch (product.kind) {
        case 'plan':
            return product.interval === 'monthly' ? 29.99 : 289.99
        case 'credit':
            return Math.round(product.credits * 1.199) / 100
        case 'machine':
            return product.size === 'medium' ? 22.99 : 79.99
        case 'storage':
            return Math.round(1199 * product.level) / 100
        default:
            return Math.round(999 * product.level) / 100
    }
}

// A price as the store writes it in the phone's language, as the lab's captures showed them.
export function mockDisplayPrice(dollars: number, language: string): { displayPrice: string; currency: string } {
    const fixed = dollars.toFixed(2)
    if (language === 'fr' || language === 'de' || language === 'es' || language === 'it' || language === 'nl' || language === 'pt') return { displayPrice: `${fixed.replace('.', ',')} €`, currency: 'EUR' }
    if (language === 'ar') return { displayPrice: `US$ ${fixed}`, currency: 'USD' }
    return { displayPrice: `$${fixed}`, currency: 'USD' }
}

function base64Url(value: object): string {
    const bytes = new TextEncoder().encode(JSON.stringify(value))
    let binary = ''
    for (const byte of bytes) binary += String.fromCharCode(byte)
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

// A subscription renews under the same original transaction for as long as its group lives: one per
// group and workspace, as Apple keeps them.
function originalTransactionId(product: StoreProduct, accountToken: string, transactionId: string): string {
    return isStoreSubscription(product) ? `mock-${product.kind}-${accountToken}` : transactionId
}

export function xcodeTransaction(product: StoreProduct, accountToken: string, { bundleId, trialDays, transactionId, now = Date.now() }: { bundleId: string; trialDays: number | null; transactionId: string; now?: number }): string {
    const header = base64Url({ alg: 'ES256', kid: 'Apple_Xcode_Key' })
    const subscription = isStoreSubscription(product)
    const days = trialDays ?? (product.kind === 'plan' && product.interval === 'yearly' ? 365 : 30)
    const payload = base64Url({
        transactionId,
        originalTransactionId: originalTransactionId(product, accountToken, transactionId),
        bundleId,
        productId: product.id,
        purchaseDate: now,
        originalPurchaseDate: now,
        ...(subscription ? { expiresDate: now + days * DAY_MS, type: 'Auto-Renewable Subscription' } : { type: 'Consumable' }),
        quantity: 1,
        appAccountToken: accountToken,
        inAppOwnershipType: 'PURCHASED',
        signedDate: now,
        environment: 'Xcode',
        transactionReason: 'PURCHASE',
        storefront: 'USA',
        ...(trialDays ? { offerType: 1, offerDiscountType: 'FREE_TRIAL', price: 0 } : { price: Math.round(priceUsd(product) * 1000) }),
        currency: 'USD',
    })
    return `${header}.${payload}.bW9jaw`
}

type MockOptions = { bundleId: string; storefront: string | null; outcome: MockOutcome; language: () => string; delayMs?: number }

export function mockStorefront({ bundleId, storefront, outcome, language, delayMs = MOCK_PURCHASE_DELAY_MS }: MockOptions): Storefront {
    let events: StorefrontEvents | null = null
    let sequence = 0
    // What this run bought and still holds, for Restore.
    const held = new Map<string, StoreTransaction>()
    const transactionOf = (product: StoreProduct, accountToken: string, trialDays: number | null): StoreTransaction => {
        sequence += 1
        const transactionId = `${Date.now()}${sequence}`
        return { productId: product.id, request: { store: 'apple', jws: xcodeTransaction(product, accountToken, { bundleId, trialDays, transactionId }) }, finish: async () => {} }
    }
    return {
        provider: Platform.OS === 'android' ? 'google' : 'apple',
        async connect(handlers) {
            events = handlers
            return () => {
                if (events === handlers) events = null
            }
        },
        async products(productIds, { trialEligible }) {
            const items: Record<string, StoreItem> = {}
            for (const id of productIds) {
                const product = storeProduct(id)
                if (!product) continue
                const amount = priceUsd(product)
                const { displayPrice, currency } = mockDisplayPrice(amount, language())
                const trialDays = trialEligible && product.kind === 'plan' && product.trial ? STORE_TRIAL_DAYS : null
                items[id] = { productId: id, displayPrice, amount, currency, trialDays, offerToken: null }
            }
            return items
        },
        async storefront() {
            return storefront
        },
        async buy(item, accountToken) {
            const product = storeProduct(item.productId)
            if (!product) throw new Error(`Unknown product ${item.productId}`)
            setTimeout(() => {
                if (outcome === 'cancel') return events?.onCancelled(item.productId)
                if (outcome === 'fail') return events?.onError('The fake store failed this purchase.', item.productId)
                const transaction = transactionOf(product, accountToken, item.trialDays)
                if (isStoreSubscription(product)) held.set(product.kind, transaction)
                events?.onTransaction(transaction)
            }, delayMs)
        },
        async restore() {
            return [...held.values()]
        },
        async manage() {},
    }
}
