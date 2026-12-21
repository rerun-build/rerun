import { storeProduct } from '@rerun/contracts'

import { mockDisplayPrice, mockStorefront, xcodeTransaction } from './mock-storefront'
import type { StoreTransaction, StorefrontEvents } from './types'

const TOKEN = '7d7c1c5e-8b8b-4b5e-9d47-0f9a4b0c2a11'

function payloadOf(jws: string): Record<string, unknown> {
    const part = jws.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '=')))
}

const events = (): StorefrontEvents & { [K in keyof StorefrontEvents]: jest.Mock } => ({ onTransaction: jest.fn(), onPending: jest.fn(), onCancelled: jest.fn(), onError: jest.fn() })

describe('the fake store', () => {
    beforeEach(() => jest.useFakeTimers())
    afterEach(() => jest.useRealTimers())

    it('writes its prices the way the store would in the phone’s language', () => {
        expect(mockDisplayPrice(29.99, 'en').displayPrice).toBe('$29.99')
        expect(mockDisplayPrice(29.99, 'fr')).toEqual({ displayPrice: '29,99 €', currency: 'EUR' })
        expect(mockDisplayPrice(29.99, 'ar').displayPrice).toBe('US$ 29.99')
    })

    it('prices every product it is asked for, with the three free days on the monthly plan only while the trial is open', async () => {
        const store = mockStorefront({ bundleId: 'build.rerun.app', storefront: 'USA', outcome: 'buy', language: () => 'en' })
        const items = await store.products(['rerun.pro.monthly', 'rerun.pro.yearly', 'rerun.credit.1000', 'nope'], { trialEligible: true })
        expect(Object.keys(items)).toEqual(['rerun.pro.monthly', 'rerun.pro.yearly', 'rerun.credit.1000'])
        expect(items['rerun.pro.monthly']).toMatchObject({ displayPrice: '$29.99', amount: 29.99, trialDays: 3 })
        expect(items['rerun.pro.yearly'].trialDays).toBeNull()
        expect(items['rerun.credit.1000'].displayPrice).toBe('$11.99')
        expect((await store.products(['rerun.pro.monthly'], { trialEligible: false }))['rerun.pro.monthly'].trialDays).toBeNull()
        expect(await store.storefront()).toBe('USA')
    })

    it('knows the monthly plan sold once the trial is spent, without free days, in the same group', async () => {
        const store = mockStorefront({ bundleId: 'build.rerun.app', storefront: null, outcome: 'buy', language: () => 'en', delayMs: 10 })
        const handlers = events()
        await store.connect(handlers)
        const items = await store.products(['rerun.pro.monthly.paid'], { trialEligible: true })
        expect(items['rerun.pro.monthly.paid']).toMatchObject({ displayPrice: '$29.99', trialDays: null })
        await store.buy(items['rerun.pro.monthly.paid'], TOKEN)
        jest.advanceTimersByTime(10)
        const payload = payloadOf(((handlers.onTransaction.mock.calls[0][0] as StoreTransaction).request as { jws: string }).jws)
        expect(payload).toMatchObject({ productId: 'rerun.pro.monthly.paid', type: 'Auto-Renewable Subscription', originalTransactionId: `mock-plan-${TOKEN}`, price: 29_990 })
        expect(payload.offerDiscountType).toBeUndefined()
    })

    it('reports a purchase as Xcode signs it, with the workspace’s token, the free trial and a stable original transaction', async () => {
        const store = mockStorefront({ bundleId: 'build.rerun.app', storefront: null, outcome: 'buy', language: () => 'en', delayMs: 10 })
        const handlers = events()
        await store.connect(handlers)
        const items = await store.products(['rerun.pro.monthly', 'rerun.credit.1000'], { trialEligible: true })

        await store.buy(items['rerun.pro.monthly'], TOKEN)
        jest.advanceTimersByTime(10)
        const plan = handlers.onTransaction.mock.calls[0][0] as StoreTransaction
        expect(plan.request.store).toBe('apple')
        const payload = payloadOf((plan.request as { jws: string }).jws)
        expect(payload).toMatchObject({ environment: 'Xcode', appAccountToken: TOKEN, productId: 'rerun.pro.monthly', bundleId: 'build.rerun.app', type: 'Auto-Renewable Subscription', offerDiscountType: 'FREE_TRIAL', originalTransactionId: `mock-plan-${TOKEN}` })

        await store.buy(items['rerun.credit.1000'], TOKEN)
        jest.advanceTimersByTime(10)
        const credit = payloadOf(((handlers.onTransaction.mock.calls[1][0] as StoreTransaction).request as { jws: string }).jws)
        expect(credit).toMatchObject({ type: 'Consumable', productId: 'rerun.credit.1000' })
        expect(credit.originalTransactionId).toBe(credit.transactionId)
        expect(credit.offerDiscountType).toBeUndefined()

        expect((await store.restore()).map(transaction => transaction.productId)).toEqual(['rerun.pro.monthly'])
    })

    it.each([
        ['fail', 'onError'],
        ['cancel', 'onCancelled'],
    ] as const)('makes every purchase %s when told to', async (outcome, event) => {
        const store = mockStorefront({ bundleId: 'build.rerun.app', storefront: null, outcome, language: () => 'en', delayMs: 10 })
        const handlers = events()
        await store.connect(handlers)
        const items = await store.products(['rerun.pro.yearly'], { trialEligible: false })
        await store.buy(items['rerun.pro.yearly'], TOKEN)
        jest.advanceTimersByTime(10)
        expect(handlers[event]).toHaveBeenCalled()
        expect(handlers.onTransaction).not.toHaveBeenCalled()
    })

    it('prices the plan in milliunits when there is no trial', () => {
        const payload = payloadOf(xcodeTransaction(storeProduct('rerun.pro.yearly')!, TOKEN, { bundleId: 'build.rerun.app', trialDays: null, transactionId: '1', now: 0 }))
        expect(payload).toMatchObject({ price: 289_990, expiresDate: 365 * 86_400_000 })
    })
})
