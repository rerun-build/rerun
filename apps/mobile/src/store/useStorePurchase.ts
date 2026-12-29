import { storeProduct, type StoreBilling, type StoreProductKind, type StoreProvider, type StorePurchaseResult } from '@rerun/contracts'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import { sendStorePurchase } from '@/api/billing'
import { ApiError } from '@/api/client'
import { useAuth } from '@/auth/AuthProvider'
import { useCaller } from '@/auth/useCaller'
import type { PurchaseStatus } from '@/components/billing/bits'
import * as Haptics from '@/lib/haptics'

import { storeConnection, storefront as defaultStorefront, storefrontCountry, type StoreListener } from './index'
import { sellsHere } from './offers'
import { purchaseAnalytics, type PurchaseSurface } from './purchase-analytics'
import type { StoreItem, StoreTransaction, Storefront } from './types'
import { useStoreBilling } from './useStoreBilling'

type PurchasedProduct = Extract<StorePurchaseResult, { ok: true }>

export type StorePurchase = {
    billing: StoreBilling | null
    // The hub's offer could not be read: the screen offers to try again.
    billingFailed: boolean
    // The store sells here and the caller may buy.
    sellable: boolean
    // The store's prices of the products this screen sells, by id: null while the store answers.
    items: Record<string, StoreItem> | null
    status: PurchaseStatus
    restoring: boolean
    purchase: (productId: string) => void
    restore: () => void
    manage: () => void
    // Asks the store for the prices again, after it gave none or not all.
    retryPrices: () => void
    // Touching another offer clears the failure line.
    clearFailure: () => void
}

type Options = {
    surface: PurchaseSurface
    kinds: readonly StoreProductKind[]
    enabled?: boolean
    onPurchased?: (purchase: PurchasedProduct) => void
    // The account is read again once the plan is bought, which takes a plan-less screen away: a screen
    // with a welcome to show first reads it itself, after.
    deferAccountRefresh?: boolean
    storefront?: Storefront
    connection?: typeof storeConnection
}

const kindOf = (productId: string) => storeProduct(productId)?.kind

// A transaction is closed in the store once the hub has applied it, here or to the workspace it
// already belongs to. One the hub turned away stays open on Google Play, which refunds a purchase left
// unacknowledged for three days; Apple refunds nothing and replays an unfinished transaction at every
// launch, so it is closed there. A payment still on its way stays open on both: the store reports it
// again once it goes through.
export function closesInStore(result: StorePurchaseResult, provider: StoreProvider): boolean {
    if (result.ok || result.reason === 'linked_elsewhere') return true
    return provider === 'apple' && result.reason !== 'pending'
}

// A purchase through the app's store, from the hub's say-so to the hub's confirmation:
//   the hub's offer and the store's prices → the store's sheet → the hub → done
// The transaction the store reports is sent to the hub before it is finished in the store: until the
// hub has it, StoreKit replays it at every launch and Google keeps it unacknowledged, so nothing paid
// for is dropped. One the hub could not take is kept, and buying the same product again sends it once more.
export function useStorePurchase({ surface, kinds, enabled = true, onPurchased, deferAccountRefresh = false, storefront = defaultStorefront(), connection = storeConnection }: Options): StorePurchase {
    const caller = useCaller()
    const { refreshMe } = useAuth()
    const { billing, failed: billingFailed, reload } = useStoreBilling()
    const t = useTranslations('mobileBilling.paywall.nothingToRestore')
    // The prices are those of the products they were read for: another workspace, another list.
    const [read, setRead] = useState<{ key: string; prices: Record<string, StoreItem> } | null>(null)
    const [status, setStatus] = useState<PurchaseStatus>('idle')
    const [restoring, setRestoring] = useState(false)
    const [attempt, setAttempt] = useState(0)
    const unsent = useRef<StoreTransaction | null>(null)
    const listener = useRef<StoreListener | null>(null)
    const sellable = enabled && sellsHere(billing)
    const kindsKey = kinds.join(',')
    const productIds = sellable ? billing.productIds.filter(id => kinds.includes(kindOf(id) as StoreProductKind)) : []
    const idsKey = productIds.join(',')
    const trialEligible = billing?.plan.offer === 'trial'
    const readKey = `${idsKey}|${trialEligible}|${attempt}`
    const provider = storefront.provider
    const analytics = (productId: string) => ({ store: provider, surface, productId })

    const fail = (productId: string, reason: string, outcome: 'failed' | 'unapplied' = 'failed') => {
        purchaseAnalytics.failed(analytics(productId), reason)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
        setStatus(outcome)
    }

    const send = async (transaction: StoreTransaction, restored: boolean): Promise<boolean> => {
        unsent.current = transaction
        if (!caller) {
            if (!restored) fail(transaction.productId, 'signed_out', 'unapplied')
            return false
        }
        try {
            const request = restored ? { ...transaction.request, restore: true } : transaction.request
            const result = await sendStorePurchase(caller, request, await storefrontCountry())
            unsent.current = null
            if (closesInStore(result, provider)) await transaction.finish().catch(error => console.warn('[store] finishing the transaction failed', error))
            if (!result.ok) {
                if (restored) purchaseAnalytics.restored(provider, surface, result.reason)
                else if (result.reason === 'pending') setStatus('idle')
                else fail(transaction.productId, result.reason, 'unapplied')
                return false
            }
            if (restored) purchaseAnalytics.restored(provider, surface, 'restored')
            else purchaseAnalytics.completed(analytics(transaction.productId), result.kind)
            // The plan's welcome plays its own success.
            if (result.kind !== 'plan') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
            if (result.kind === 'plan' && !deferAccountRefresh) await refreshMe().catch(() => {})
            void reload()
            setStatus('idle')
            onPurchased?.(result)
            return true
        } catch (error) {
            console.warn('[store] sending the purchase failed', error instanceof ApiError ? `${error.status} ${error.message}` : error)
            fail(transaction.productId, error instanceof ApiError ? `hub_${error.status}` : 'network', 'unapplied')
            return false
        }
    }

    const onTransaction = useEffectEvent((transaction: StoreTransaction) => void send(transaction, false))
    const onCancelled = useEffectEvent((productId: string | null) => {
        if (productId) purchaseAnalytics.cancelled(analytics(productId))
        setStatus('idle')
    })
    const onPending = useEffectEvent(() => setStatus('idle'))
    const onError = useEffectEvent((message: string, productId: string | null) => fail(productId ?? '', message))
    const onViewed = useEffectEvent(() => purchaseAnalytics.viewed(provider, surface))

    useEffect(() => {
        if (!idsKey) return
        let alive = true
        let leave: (() => void) | null = null
        const ids = idsKey.split(',')
        const own: StoreListener = {
            accepts: productId => ids.includes(productId),
            onTransaction: transaction => onTransaction(transaction),
            onCancelled: productId => onCancelled(productId),
            onPending: () => onPending(),
            onError: (message, productId) => onError(message, productId),
        }
        listener.current = own
        ;(async () => {
            try {
                const left = await connection.join(own)
                if (!alive) return left()
                leave = left
                const prices = await storefront.products(ids, { trialEligible })
                if (!alive) return
                setRead({ key: readKey, prices })
                onViewed()
            } catch (error) {
                console.warn('[store] loading the products failed', error)
                if (alive) setRead({ key: readKey, prices: {} })
            }
        })()
        return () => {
            alive = false
            leave?.()
            if (listener.current === own) listener.current = null
        }
    }, [idsKey, readKey, trialEligible, storefront, connection, kindsKey, attempt])

    const items = sellable && read?.key === readKey ? read.prices : null

    const purchase = (productId: string) => {
        const item = items?.[productId]
        const token = billing?.accountToken
        if (!item || !token || status === 'buying') return
        setStatus('buying')
        if (unsent.current?.productId === productId) {
            void send(unsent.current, false)
            return
        }
        if (listener.current) connection.buying(listener.current)
        purchaseAnalytics.started(analytics(productId), item.trialDays !== null)
        storefront.buy(item, token).catch(error => {
            console.warn('[store] opening the purchase failed', error)
            fail(productId, 'request')
        })
    }

    const restore = () => {
        if (restoring) return
        setRestoring(true)
        storefront
            .restore()
            .then(async transactions => {
                const ours = transactions.filter(transaction => productIds.includes(transaction.productId))
                let restored = false
                for (const transaction of ours) restored = (await send(transaction, true)) || restored
                if (!restored) {
                    if (ours.length === 0) purchaseAnalytics.restored(provider, surface, 'nothing')
                    Alert.alert(t('title'), t('message'))
                }
            })
            .catch(error => {
                console.warn('[store] restoring failed', error)
                Alert.alert(t('title'), t('message'))
            })
            .finally(() => setRestoring(false))
    }

    const manage = () => {
        const current = billing?.options.storeProducts.find(id => kindOf(id) === 'plan') ?? productIds[0]
        storefront.manage(current).catch(error => console.warn('[store] opening the subscriptions failed', error))
    }

    const retryPrices = () => {
        void reload()
        setAttempt(current => current + 1)
    }

    return { billing, billingFailed, sellable, items, status, restoring, purchase, restore, manage, retryPrices, clearFailure: () => setStatus(current => (current === 'failed' || current === 'unapplied' ? 'idle' : current)) }
}
