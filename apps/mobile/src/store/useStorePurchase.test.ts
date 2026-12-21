import type { StoreBilling, StorePurchaseResult } from '@rerun/contracts'
import { act, renderHook, waitFor } from '@testing-library/react-native'
import { Alert } from 'react-native'

import { ApiError } from '@/api/client'

import { ACCOUNT_TOKEN, ITEMS, NOT_SOLD, SELLING } from './__fixtures__/store-billing'
import { createStoreConnection } from './connection'
import type { StoreItem, StoreTransaction, Storefront, StorefrontEvents } from './types'
import { closesInStore, useStorePurchase } from './useStorePurchase'

const mockSend = jest.fn<Promise<StorePurchaseResult>, [unknown, unknown, unknown]>()
const mockRefreshMe = jest.fn(async () => {})
const mockReload = jest.fn(async () => null)
let mockBilling: StoreBilling | null = SELLING
let mockCaller: { accessToken: string; workspaceId: number } | null = { accessToken: 't', workspaceId: 7 }

jest.mock('@/api/billing', () => ({ sendStorePurchase: (...args: [unknown, unknown, unknown]) => mockSend(...args) }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 't' }, me: { workspace: { id: 7 } }, refreshMe: mockRefreshMe }) }))
jest.mock('@/auth/useCaller', () => ({ useCaller: () => mockCaller }))
jest.mock('./index', () => ({ storefront: () => ({ provider: 'apple' }), storefrontCountry: async () => 'FRA', storeConnection: {} }))
jest.mock('./useStoreBilling', () => ({ ...jest.requireActual('./useStoreBilling'), useStoreBilling: () => ({ billing: mockBilling, reload: mockReload }) }))
jest.mock('./purchase-analytics', () => ({ purchaseAnalytics: { viewed: jest.fn(), started: jest.fn(), completed: jest.fn(), cancelled: jest.fn(), failed: jest.fn(), restored: jest.fn() } }))

const mockAnalytics = (jest.requireMock('./purchase-analytics') as { purchaseAnalytics: Record<string, jest.Mock> }).purchaseAnalytics

// A store that reports what the test tells it to, the way expo-iap's listeners do.
function fakeStore(items: Record<string, StoreItem> = ITEMS) {
    let events: StorefrontEvents | null = null
    const finish = jest.fn(async () => {})
    const store = {
        provider: 'apple' as const,
        connect: jest.fn(async (handlers: StorefrontEvents) => {
            events = handlers
            return () => {
                events = null
            }
        }),
        products: jest.fn(async (ids: string[]) => Object.fromEntries(ids.flatMap(id => (items[id] ? [[id, items[id]]] : [])))),
        storefront: jest.fn(async () => 'FRA'),
        buy: jest.fn(async () => {}),
        restore: jest.fn(async (): Promise<StoreTransaction[]> => []),
        manage: jest.fn(async () => {}),
    } satisfies Storefront
    const emit = (productId = 'rerun.pro.monthly') => events?.onTransaction({ productId, request: { store: 'apple', jws: `signed-${productId}` }, finish })
    return { store, emit, events: () => events!, finish }
}

async function mounted(fake: ReturnType<typeof fakeStore>, kinds: ('plan' | 'credit')[] = ['plan'], onPurchased = jest.fn(), deferAccountRefresh = false) {
    const connection = createStoreConnection(() => fake.store)
    const hook = await renderHook(() => useStorePurchase({ surface: 'upgrade', kinds, onPurchased, deferAccountRefresh, storefront: fake.store, connection }))
    await waitFor(() => expect(hook.result.current.items).not.toBeNull())
    return { ...hook, onPurchased }
}

describe('useStorePurchase', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockBilling = SELLING
        mockCaller = { accessToken: 't', workspaceId: 7 }
        mockSend.mockResolvedValue({ ok: true, productId: 'rerun.pro.monthly', kind: 'plan' })
    })

    it('prices only the products of its screen, the trial open where Rerun still grants it', async () => {
        const fake = fakeStore()
        const { result } = await mounted(fake)
        expect(fake.store.products).toHaveBeenCalledWith(['rerun.pro.monthly', 'rerun.pro.monthly.paid', 'rerun.pro.yearly'], { trialEligible: true })
        expect(Object.keys(result.current.items!)).toEqual(['rerun.pro.monthly', 'rerun.pro.monthly.paid', 'rerun.pro.yearly'])
        expect(mockAnalytics.viewed).toHaveBeenCalledWith('apple', 'upgrade')
    })

    it('buys with the account token, sends the transaction to the hub before finishing it, then reads the account again', async () => {
        const fake = fakeStore()
        const { result, onPurchased } = await mounted(fake)
        await act(async () => result.current.purchase('rerun.pro.monthly'))
        expect(fake.store.buy).toHaveBeenCalledWith(ITEMS['rerun.pro.monthly'], ACCOUNT_TOKEN)
        expect(result.current.status).toBe('buying')

        mockSend.mockImplementationOnce(async () => {
            expect(fake.finish).not.toHaveBeenCalled()
            return { ok: true, productId: 'rerun.pro.monthly', kind: 'plan' }
        })
        await act(async () => fake.emit())
        expect(mockSend).toHaveBeenCalledWith({ accessToken: 't', workspaceId: 7 }, { store: 'apple', jws: 'signed-rerun.pro.monthly' }, 'FRA')
        expect(fake.finish).toHaveBeenCalled()
        expect(mockRefreshMe).toHaveBeenCalled()
        expect(mockReload).toHaveBeenCalled()
        expect(onPurchased).toHaveBeenCalledWith({ ok: true, productId: 'rerun.pro.monthly', kind: 'plan' })
        expect(result.current.status).toBe('idle')
        expect(mockAnalytics.started).toHaveBeenCalledWith({ store: 'apple', surface: 'upgrade', productId: 'rerun.pro.monthly' }, true)
    })

    it('leaves the account to a screen that has a welcome to show first', async () => {
        const fake = fakeStore()
        const { result } = await mounted(fake, ['plan'], jest.fn(), true)
        await act(async () => result.current.purchase('rerun.pro.monthly'))
        await act(async () => fake.emit())
        expect(mockRefreshMe).not.toHaveBeenCalled()
    })

    it('goes back to the offer, quietly, when the sheet is closed', async () => {
        const fake = fakeStore()
        const { result } = await mounted(fake)
        await act(async () => result.current.purchase('rerun.pro.yearly'))
        await act(async () => fake.events().onCancelled('rerun.pro.yearly'))
        expect(result.current.status).toBe('idle')
        expect(mockAnalytics.cancelled).toHaveBeenCalled()
    })

    it('says a failure of the store, and clears it on the next choice', async () => {
        const fake = fakeStore()
        const { result } = await mounted(fake)
        await act(async () => result.current.purchase('rerun.pro.yearly'))
        await act(async () => fake.events().onError('offline', 'rerun.pro.yearly'))
        expect(result.current.status).toBe('failed')
        await act(async () => result.current.clearFailure())
        expect(result.current.status).toBe('idle')
    })

    it('keeps a transaction the hub could not take, unfinished, and sends it again on the next purchase', async () => {
        const fake = fakeStore()
        const { result } = await mounted(fake)
        mockSend.mockRejectedValueOnce(new ApiError(500, 'Internal error'))
        await act(async () => fake.emit())
        expect(result.current.status).toBe('unapplied')
        expect(fake.finish).not.toHaveBeenCalled()

        await act(async () => result.current.purchase('rerun.pro.monthly'))
        expect(fake.store.buy).not.toHaveBeenCalled()
        expect(mockSend).toHaveBeenCalledTimes(2)
        expect(fake.finish).toHaveBeenCalled()
    })

    it('finishes a purchase another workspace already holds, says the refusal, and leaves a pending one open', async () => {
        const fake = fakeStore()
        const { result, onPurchased } = await mounted(fake)
        mockSend.mockResolvedValueOnce({ ok: false, reason: 'linked_elsewhere' })
        await act(async () => fake.emit())
        expect(fake.finish).toHaveBeenCalledTimes(1)
        expect(result.current.status).toBe('unapplied')
        expect(mockAnalytics.failed).toHaveBeenCalledWith(expect.objectContaining({ productId: 'rerun.pro.monthly' }), 'linked_elsewhere')
        mockSend.mockResolvedValueOnce({ ok: false, reason: 'pending' })
        await act(async () => fake.emit())
        expect(fake.finish).toHaveBeenCalledTimes(1)
        expect(onPurchased).not.toHaveBeenCalled()
    })

    it('closes a transaction only once the hub applied it, except on the App Store, which would replay it at every launch', () => {
        expect(closesInStore({ ok: true, productId: 'rerun.pro.monthly', kind: 'plan' }, 'google')).toBe(true)
        expect(closesInStore({ ok: false, reason: 'linked_elsewhere' }, 'google')).toBe(true)
        expect(closesInStore({ ok: false, reason: 'billed_on_web' }, 'google')).toBe(false)
        expect(closesInStore({ ok: false, reason: 'unknown_product' }, 'google')).toBe(false)
        expect(closesInStore({ ok: false, reason: 'billed_on_web' }, 'apple')).toBe(true)
        expect(closesInStore({ ok: false, reason: 'pending' }, 'apple')).toBe(false)
        expect(closesInStore({ ok: false, reason: 'pending' }, 'google')).toBe(false)
    })

    it('leaves a Google Play purchase the hub refused unacknowledged, for Google to refund', async () => {
        const fake = fakeStore()
        const store = { ...fake.store, provider: 'google' as const }
        const connection = createStoreConnection(() => store)
        const { result } = await renderHook(() => useStorePurchase({ surface: 'upgrade', kinds: ['plan'], storefront: store, connection }))
        await waitFor(() => expect(result.current.items).not.toBeNull())
        mockSend.mockResolvedValueOnce({ ok: false, reason: 'other_store' })
        await act(async () => fake.emit())
        expect(fake.finish).not.toHaveBeenCalled()
        expect(result.current.status).toBe('unapplied')
    })

    it('gives the button back when the account went away before the hub could hear of the purchase', async () => {
        const fake = fakeStore()
        const { result, rerender } = await mounted(fake)
        await act(async () => result.current.purchase('rerun.pro.monthly'))
        expect(result.current.status).toBe('buying')
        mockCaller = null
        await rerender({})
        await act(async () => fake.emit())
        expect(result.current.status).toBe('unapplied')
        expect(mockSend).not.toHaveBeenCalled()
        expect(fake.finish).not.toHaveBeenCalled()
        expect(mockAnalytics.failed).toHaveBeenCalledWith(expect.anything(), 'signed_out')
    })

    it('asks the store again for prices it did not give', async () => {
        const fake = fakeStore()
        fake.store.products.mockRejectedValueOnce(new Error('offline'))
        const connection = createStoreConnection(() => fake.store)
        const { result } = await renderHook(() => useStorePurchase({ surface: 'upgrade', kinds: ['plan'], storefront: fake.store, connection }))
        await waitFor(() => expect(result.current.items).toEqual({}))
        await act(async () => result.current.retryPrices())
        await waitFor(() => expect(Object.keys(result.current.items ?? {})).toHaveLength(3))
        expect(fake.store.products).toHaveBeenCalledTimes(2)
        expect(mockReload).toHaveBeenCalled()
    })

    it('restores the purchases of its own products, or says there is none', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
        const fake = fakeStore()
        const { result, onPurchased } = await mounted(fake)
        await act(async () => result.current.restore())
        await waitFor(() => expect(alert).toHaveBeenCalledWith('Nothing to restore', 'No Rerun Pro subscription is linked to this account.'))

        const finish = jest.fn(async () => {})
        fake.store.restore.mockResolvedValueOnce([
            { productId: 'rerun.credit.1000', request: { store: 'apple', jws: 'credit' }, finish },
            { productId: 'rerun.pro.monthly', request: { store: 'apple', jws: 'old' }, finish },
        ])
        await act(async () => result.current.restore())
        await waitFor(() => expect(onPurchased).toHaveBeenCalled())
        expect(mockSend).toHaveBeenCalledTimes(1)
        expect(mockSend).toHaveBeenLastCalledWith(expect.anything(), { store: 'apple', jws: 'old', restore: true }, 'FRA')
        alert.mockRestore()
    })

    it('ignores a transaction of a product another screen sells', async () => {
        const fake = fakeStore()
        await mounted(fake)
        await act(async () => fake.emit('rerun.credit.1000'))
        expect(mockSend).not.toHaveBeenCalled()
    })

    it('sells nothing and never asks the store where the hub sells nothing', async () => {
        mockBilling = NOT_SOLD
        const fake = fakeStore()
        const connection = createStoreConnection(() => fake.store)
        const { result } = await renderHook(() => useStorePurchase({ surface: 'no_plan', kinds: ['plan'], storefront: fake.store, connection }))
        expect(result.current.sellable).toBe(false)
        expect(result.current.items).toBeNull()
        expect(fake.store.connect).not.toHaveBeenCalled()
    })

    it('opens the store’s page of the plan it bills', async () => {
        mockBilling = { ...SELLING, options: { ...SELLING.options, storeProducts: ['rerun.pro.yearly'] } }
        const fake = fakeStore()
        const { result } = await mounted(fake)
        await act(async () => result.current.manage())
        expect(fake.store.manage).toHaveBeenCalledWith('rerun.pro.yearly')
    })
})
