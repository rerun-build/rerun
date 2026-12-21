import { isStoreSubscription, MACHINE_SIZES, storeProduct, US_STOREFRONT, type StoreProduct } from '@rerun/contracts'
import * as Application from 'expo-application'
import {
    ErrorCode,
    deepLinkToSubscriptions,
    endConnection,
    fetchProducts,
    finishTransaction,
    getAvailablePurchases,
    getStorefront,
    initConnection,
    isEligibleForIntroOfferIOS,
    purchaseErrorListener,
    purchaseUpdatedListener,
    requestPurchase,
    restorePurchases,
    showManageSubscriptionsIOS,
    type Product,
    type ProductSubscription,
    type ProductSubscriptionAndroid,
    type ProductSubscriptionIOS,
    type Purchase,
    type SubscriptionOffer,
    type SubscriptionProductReplacementParamsAndroid,
} from 'expo-iap'
import { Platform } from 'react-native'

import type { StoreItem, StoreTransaction, Storefront } from './types'

const DAYS_PER_UNIT: Record<string, number> = { day: 1, week: 7, month: 30, year: 365 }

// `P3D`, `P1W`, `P1M`: the length of a Google Play pricing phase.
export function isoPeriodDays(period: string | null | undefined): number | null {
    const match = /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?$/.exec(period ?? '')
    if (!match) return null
    const [, years, months, weeks, days] = match.map(part => Number(part ?? 0))
    const total = years * 365 + months * 30 + weeks * 7 + days
    return total > 0 ? total : null
}

// StoreKit names the country by ISO 3166-1 alpha-3 (`USA`), Google Play by alpha-2 (`US`). The hub
// only tells the United States apart, so only its code is mapped; any other is sent as the store said it.
export function normalizedStorefront(code: string | null | undefined): string | null {
    const upper = code?.trim().toUpperCase()
    if (!upper) return null
    return upper === 'US' ? US_STOREFRONT : upper
}

function offerDays(offer: SubscriptionOffer): number | null {
    if (!offer.period) return null
    const perUnit = DAYS_PER_UNIT[offer.period.unit]
    return perUnit ? perUnit * offer.period.value * (offer.periodCount ?? 1) : null
}

// The free introductory offer of a subscription. Apple decides who gets it, per Apple Account: a
// spent one is not offered again, whatever Rerun says.
async function appleSubscription(product: ProductSubscriptionIOS): Promise<StoreItem> {
    const intro = product.subscriptionOffers?.find(offer => offer.type === 'introductory' && offer.paymentMode === 'free-trial')
    const days = intro ? offerDays(intro) : null
    const eligible = days && product.subscriptionGroupIdIOS ? await isEligibleForIntroOfferIOS(product.subscriptionGroupIdIOS).catch(() => true) : Boolean(days)
    return { productId: product.id, displayPrice: product.displayPrice, amount: product.price ?? null, currency: product.currency ?? null, trialDays: eligible ? days : null, offerToken: null }
}

const phasesOf = (offer: SubscriptionOffer) => offer.pricingPhasesAndroid?.pricingPhaseList ?? []
const isFree = (offer: SubscriptionOffer) => phasesOf(offer).some(phase => phase.priceAmountMicros === '0')

// Only the monthly plan's product sold with its free days takes them: the same plan sold once the
// trial is spent (`rerun.pro.monthly.paid`) has its base plan alone.
function sellsTrial(productId: string): boolean {
    const product = storeProduct(productId)
    return product?.kind === 'plan' && product.trial === true
}

// Google lists only the offers this Google account may take: the free days are there for a new
// subscriber and gone otherwise. Rerun's own rule, one trial per workspace, can drop them too.
function googleSubscription(product: ProductSubscriptionAndroid, trialEligible: boolean): StoreItem | null {
    const offers = product.subscriptionOffers ?? []
    const trial = sellsTrial(product.id) ? offers.find(isFree) : undefined
    const plain = offers.find(offer => !isFree(offer) && phasesOf(offer).length === 1) ?? offers.find(offer => !isFree(offer))
    const chosen = trialEligible && trial ? trial : plain
    if (!chosen?.offerTokenAndroid) return null
    const recurring = phasesOf(chosen).at(-1)
    const freePhase = phasesOf(chosen).find(phase => phase.priceAmountMicros === '0')
    return {
        productId: product.id,
        displayPrice: recurring?.formattedPrice ?? product.displayPrice,
        amount: recurring ? Number(recurring.priceAmountMicros) / 1_000_000 : (product.price ?? null),
        currency: recurring?.priceCurrencyCode ?? product.currency ?? null,
        trialDays: freePhase ? isoPeriodDays(freePhase.billingPeriod) : null,
        offerToken: chosen.offerTokenAndroid,
    }
}

function consumable(product: Product): StoreItem {
    return { productId: product.id, displayPrice: product.displayPrice, amount: product.price ?? null, currency: product.currency ?? null, trialDays: null, offerToken: null }
}

function transactionOf(purchase: Purchase): StoreTransaction | null {
    const product = storeProduct(purchase.productId)
    if (!purchase.purchaseToken || !product) return null
    const request = Platform.OS === 'ios' ? { store: 'apple' as const, jws: purchase.purchaseToken } : { store: 'google' as const, purchaseToken: purchase.purchaseToken, productId: purchase.productId }
    // A credit pack is consumed, so it can be bought again; a subscription is only acknowledged.
    return { productId: purchase.productId, request, finish: () => finishTransaction({ purchase, isConsumable: !isStoreSubscription(product) }) }
}

function isSubscriptionId(productId: string): boolean {
    const product = storeProduct(productId)
    return product ? isStoreSubscription(product) : false
}

// Where a product sits in its group: the yearly plan above the monthly one, a larger machine, more
// accounts or storage.
function rankInGroup(product: StoreProduct): number {
    if (product.kind === 'plan') return product.interval === 'yearly' ? 1 : 0
    if (product.kind === 'machine') return MACHINE_SIZES.indexOf(product.size)
    return 'level' in product ? product.level : 0
}

// The error listener already reports a cancelled, pending or second request: the promise that rejects
// with it too is not a second failure.
const REPORTED_BY_LISTENER = new Set<string>([ErrorCode.UserCancelled, ErrorCode.DeferredPayment, ErrorCode.Pending, ErrorCode.PurchaseInProgress])

async function requestReported(request: Parameters<typeof requestPurchase>[0]): Promise<void> {
    try {
        await requestPurchase(request)
    } catch (error) {
        if (REPORTED_BY_LISTENER.has((error as { code?: string } | null)?.code ?? '')) return
        throw error
    }
}

// Google Play, unlike the App Store, does not keep one subscription per group on its own: buying the
// next level of a group the account already holds would open a second subscription beside it. The
// held one is replaced instead, at once and prorated for a step up, at its renewal for a step down.
// Null when the account holds nothing of the group.
export async function googleReplacement(productId: string): Promise<{ purchaseToken: string; subscriptionProductReplacementParams: SubscriptionProductReplacementParamsAndroid } | null> {
    const product = storeProduct(productId)
    if (!product || !isStoreSubscription(product)) return null
    const purchases = await getAvailablePurchases({ onlyIncludeActiveItemsIOS: true })
    for (const purchase of purchases) {
        const held = storeProduct(purchase.productId)
        if (!held || held.kind !== product.kind || held.id === product.id || !purchase.purchaseToken || purchase.purchaseState === 'pending') continue
        const replacementMode = rankInGroup(product) >= rankInGroup(held) ? 'with-time-proration' : 'deferred'
        return { purchaseToken: purchase.purchaseToken, subscriptionProductReplacementParams: { oldProductId: held.id, replacementMode } }
    }
    return null
}

export const nativeStorefront: Storefront = {
    provider: Platform.OS === 'android' ? 'google' : 'apple',

    async connect(events) {
        await initConnection()
        const updates = purchaseUpdatedListener(purchase => {
            if (purchase.purchaseState === 'pending') return events.onPending(purchase.productId)
            const transaction = transactionOf(purchase)
            if (transaction) events.onTransaction(transaction)
        })
        const errors = purchaseErrorListener(error => {
            const productId = error.productId ?? null
            if (error.code === ErrorCode.UserCancelled) events.onCancelled(productId)
            else if (error.code === ErrorCode.DeferredPayment || error.code === ErrorCode.Pending) events.onPending(productId)
            // A second request while one runs: the first one goes on, this is not its failure.
            else if (error.code !== ErrorCode.PurchaseInProgress) events.onError(String(error.code), productId)
        })
        return () => {
            updates.remove()
            errors.remove()
            void endConnection().catch(() => {})
        }
    },

    async products(productIds, { trialEligible }) {
        const subscriptionIds = productIds.filter(isSubscriptionId)
        const consumableIds = productIds.filter(id => !isSubscriptionId(id))
        const [subscriptions, consumables] = await Promise.all([
            subscriptionIds.length ? ((await fetchProducts({ skus: subscriptionIds, type: 'subs' })) ?? []) as ProductSubscription[] : [],
            consumableIds.length ? ((await fetchProducts({ skus: consumableIds, type: 'in-app' })) ?? []) as Product[] : [],
        ])
        const items = await Promise.all([...subscriptions.map(product => (product.platform === 'ios' ? appleSubscription(product) : googleSubscription(product, trialEligible))), ...consumables.map(consumable)])
        return Object.fromEntries(items.flatMap(item => (item && productIds.includes(item.productId) ? [[item.productId, item]] : [])))
    },

    async storefront() {
        await initConnection().catch(() => false)
        return normalizedStorefront(await getStorefront().catch(() => null))
    },

    async buy(item, accountToken) {
        if (isSubscriptionId(item.productId)) {
            const replacement = Platform.OS === 'android' ? await googleReplacement(item.productId) : null
            await requestReported({
                type: 'subs',
                request: {
                    apple: { sku: item.productId, appAccountToken: accountToken },
                    google: { skus: [item.productId], obfuscatedAccountId: accountToken, subscriptionOffers: item.offerToken ? [{ sku: item.productId, offerToken: item.offerToken }] : [], ...replacement },
                },
            })
            return
        }
        await requestReported({ type: 'in-app', request: { apple: { sku: item.productId, appAccountToken: accountToken }, google: { skus: [item.productId], obfuscatedAccountId: accountToken } } })
    },

    async restore() {
        await restorePurchases()
        const purchases = await getAvailablePurchases({ onlyIncludeActiveItemsIOS: true })
        return purchases.filter(purchase => purchase.purchaseState !== 'pending').flatMap(purchase => transactionOf(purchase) ?? [])
    },

    async manage(productId) {
        await initConnection().catch(() => false)
        if (Platform.OS === 'ios') await showManageSubscriptionsIOS()
        else await deepLinkToSubscriptions({ skuAndroid: productId, packageNameAndroid: Application.applicationId })
    },
}
