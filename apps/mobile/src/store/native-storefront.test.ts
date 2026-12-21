import { Platform } from 'react-native'

import { googleReplacement, isoPeriodDays, nativeStorefront, normalizedStorefront } from './native-storefront'

jest.mock('expo-iap', () => ({
    ErrorCode: { UserCancelled: 'user-cancelled', DeferredPayment: 'deferred-payment', Pending: 'pending', PurchaseInProgress: 'purchase-in-progress' },
    fetchProducts: jest.fn(),
    isEligibleForIntroOfferIOS: jest.fn(async () => true),
    requestPurchase: jest.fn(async () => null),
    initConnection: jest.fn(async () => true),
    endConnection: jest.fn(async () => true),
    getStorefront: jest.fn(async () => 'USA'),
    finishTransaction: jest.fn(async () => {}),
    restorePurchases: jest.fn(async () => {}),
    getAvailablePurchases: jest.fn(async () => []),
    purchaseUpdatedListener: jest.fn(() => ({ remove: jest.fn() })),
    purchaseErrorListener: jest.fn(() => ({ remove: jest.fn() })),
    showManageSubscriptionsIOS: jest.fn(async () => []),
    deepLinkToSubscriptions: jest.fn(async () => {}),
}))
jest.mock('expo-application', () => ({ applicationId: 'build.rerun.app' }))

const mockIap = jest.requireMock('expo-iap') as Record<string, jest.Mock>

const TOKEN = 'token'
const phase = (micros: string, period: string, formatted: string) => ({ billingCycleCount: 1, billingPeriod: period, formattedPrice: formatted, priceAmountMicros: micros, priceCurrencyCode: 'EUR', recurrenceMode: micros === '0' ? 2 : 1 })

describe('the native store, either side', () => {
    beforeEach(() => jest.clearAllMocks())

    it('reads the length of a Google Play phase', () => {
        expect(isoPeriodDays('P3D')).toBe(3)
        expect(isoPeriodDays('P1W')).toBe(7)
        expect(isoPeriodDays('P1M')).toBe(30)
        expect(isoPeriodDays('nope')).toBeNull()
    })

    it('names the United States the way the hub knows it, whichever store answers', () => {
        expect(normalizedStorefront('US')).toBe('USA')
        expect(normalizedStorefront('usa')).toBe('USA')
        expect(normalizedStorefront('FRA')).toBe('FRA')
        expect(normalizedStorefront('')).toBeNull()
    })

    it('asks for subscriptions and consumables apart', async () => {
        mockIap.fetchProducts.mockResolvedValue([])
        await nativeStorefront.products(['rerun.pro.monthly', 'rerun.credit.1000'], { trialEligible: true })
        expect(mockIap.fetchProducts).toHaveBeenCalledWith({ skus: ['rerun.pro.monthly'], type: 'subs' })
        expect(mockIap.fetchProducts).toHaveBeenCalledWith({ skus: ['rerun.credit.1000'], type: 'in-app' })
    })

    it('buys a credit pack as a one-time purchase, with the workspace’s token', async () => {
        await nativeStorefront.buy({ productId: 'rerun.credit.1000', displayPrice: '$11.99', amount: 11.99, currency: 'USD', trialDays: null, offerToken: null }, TOKEN)
        expect(mockIap.requestPurchase).toHaveBeenCalledWith({ type: 'in-app', request: { apple: { sku: 'rerun.credit.1000', appAccountToken: TOKEN }, google: { skus: ['rerun.credit.1000'], obfuscatedAccountId: TOKEN } } })
    })

    it('says a cancelled sheet, a waiting payment and a failure apart, and ignores a second request', async () => {
        const events = { onTransaction: jest.fn(), onPending: jest.fn(), onCancelled: jest.fn(), onError: jest.fn() }
        await nativeStorefront.connect(events)
        const onError = mockIap.purchaseErrorListener.mock.calls[0][0] as (error: { code: string; message: string; productId?: string }) => void
        onError({ code: 'user-cancelled', message: '', productId: 'rerun.pro.monthly' })
        onError({ code: 'deferred-payment', message: '' })
        onError({ code: 'purchase-in-progress', message: '' })
        onError({ code: 'network-error', message: 'offline', productId: 'rerun.pro.monthly' })
        expect(events.onCancelled).toHaveBeenCalledWith('rerun.pro.monthly')
        expect(events.onPending).toHaveBeenCalledWith(null)
        expect(events.onError).toHaveBeenCalledTimes(1)
        expect(events.onError).toHaveBeenCalledWith('network-error', 'rerun.pro.monthly')
    })

    it('finishes a credit pack as consumed, a subscription as acknowledged', async () => {
        const events = { onTransaction: jest.fn(), onPending: jest.fn(), onCancelled: jest.fn(), onError: jest.fn() }
        await nativeStorefront.connect(events)
        const onPurchase = mockIap.purchaseUpdatedListener.mock.calls[0][0] as (purchase: object) => void
        onPurchase({ productId: 'rerun.credit.1000', purchaseToken: 'signed', purchaseState: 'purchased' })
        onPurchase({ productId: 'rerun.pro.monthly', purchaseToken: 'signed-plan', purchaseState: 'purchased' })
        onPurchase({ productId: 'rerun.pro.yearly', purchaseToken: 'later', purchaseState: 'pending' })
        expect(events.onTransaction).toHaveBeenCalledTimes(2)
        await events.onTransaction.mock.calls[0][0].finish()
        await events.onTransaction.mock.calls[1][0].finish()
        expect(mockIap.finishTransaction).toHaveBeenNthCalledWith(1, expect.objectContaining({ isConsumable: true }))
        expect(mockIap.finishTransaction).toHaveBeenNthCalledWith(2, expect.objectContaining({ isConsumable: false }))
        expect(events.onPending).toHaveBeenCalledWith('rerun.pro.yearly')
    })

    it('reads the storefront once the store is connected', async () => {
        expect(await nativeStorefront.storefront()).toBe('USA')
        expect(mockIap.initConnection).toHaveBeenCalled()
        mockIap.getStorefront.mockRejectedValueOnce(new Error('not supported'))
        expect(await nativeStorefront.storefront()).toBeNull()
    })
})

const describeOnIos = Platform.OS === 'ios' ? describe : describe.skip
const describeOnAndroid = Platform.OS === 'android' ? describe : describe.skip

describeOnIos('the native store on iOS', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockIap.isEligibleForIntroOfferIOS.mockResolvedValue(true)
    })

    const monthly = { id: 'rerun.pro.monthly', platform: 'ios', type: 'subs', displayPrice: '$29.99', price: 29.99, currency: 'USD', subscriptionGroupIdIOS: '21582301', subscriptionOffers: [{ id: 'intro', type: 'introductory', paymentMode: 'free-trial', period: { unit: 'day', value: 3 }, periodCount: 1, displayPrice: '$0.00', price: 0 }] }

    it('reads the three free days and asks Apple whether this account still has them', async () => {
        mockIap.fetchProducts.mockResolvedValue([monthly])
        expect((await nativeStorefront.products(['rerun.pro.monthly'], { trialEligible: true }))['rerun.pro.monthly']).toEqual({ productId: 'rerun.pro.monthly', displayPrice: '$29.99', amount: 29.99, currency: 'USD', trialDays: 3, offerToken: null })
        mockIap.isEligibleForIntroOfferIOS.mockResolvedValueOnce(false)
        expect((await nativeStorefront.products(['rerun.pro.monthly'], { trialEligible: true }))['rerun.pro.monthly'].trialDays).toBeNull()
    })

    it('buys a subscription with the account token as appAccountToken', async () => {
        await nativeStorefront.buy({ productId: 'rerun.pro.monthly', displayPrice: '$29.99', amount: 29.99, currency: 'USD', trialDays: 3, offerToken: null }, TOKEN)
        expect(mockIap.requestPurchase).toHaveBeenCalledWith(expect.objectContaining({ type: 'subs', request: expect.objectContaining({ apple: { sku: 'rerun.pro.monthly', appAccountToken: TOKEN } }) }))
    })

    it('sends the signed transaction to the hub as Apple’s', async () => {
        const events = { onTransaction: jest.fn(), onPending: jest.fn(), onCancelled: jest.fn(), onError: jest.fn() }
        await nativeStorefront.connect(events)
        ;(mockIap.purchaseUpdatedListener.mock.calls[0][0] as (purchase: object) => void)({ productId: 'rerun.pro.monthly', purchaseToken: 'jws', purchaseState: 'purchased' })
        expect(events.onTransaction.mock.calls[0][0].request).toEqual({ store: 'apple', jws: 'jws' })
    })

    it('opens the App Store subscriptions', async () => {
        await nativeStorefront.manage()
        expect(mockIap.showManageSubscriptionsIOS).toHaveBeenCalled()
    })
})

describeOnAndroid('the native store on Android', () => {
    beforeEach(() => jest.clearAllMocks())

    const monthly = {
        id: 'rerun.pro.monthly',
        platform: 'android',
        type: 'subs',
        displayPrice: '29,99 €',
        subscriptionOffers: [
            { id: 'free-days', basePlanIdAndroid: 'monthly', offerTokenAndroid: 'trial-token', type: 'introductory', displayPrice: '0 €', price: 0, pricingPhasesAndroid: { pricingPhaseList: [phase('0', 'P3D', 'Free'), phase('29990000', 'P1M', '29,99 €')] } },
            { id: 'monthly', basePlanIdAndroid: 'monthly', offerTokenAndroid: 'base-token', type: 'promotional', displayPrice: '29,99 €', price: 29.99, pricingPhasesAndroid: { pricingPhaseList: [phase('29990000', 'P1M', '29,99 €')] } },
        ],
    }

    it('takes the free days offer for a workspace that never had a trial', async () => {
        mockIap.fetchProducts.mockResolvedValue([monthly])
        expect((await nativeStorefront.products(['rerun.pro.monthly'], { trialEligible: true }))['rerun.pro.monthly']).toEqual({ productId: 'rerun.pro.monthly', displayPrice: '29,99 €', amount: 29.99, currency: 'EUR', trialDays: 3, offerToken: 'trial-token' })
    })

    it('takes the base plan once Rerun says the trial is spent', async () => {
        mockIap.fetchProducts.mockResolvedValue([monthly])
        expect((await nativeStorefront.products(['rerun.pro.monthly'], { trialEligible: false }))['rerun.pro.monthly']).toMatchObject({ trialDays: null, offerToken: 'base-token' })
    })

    it('passes the account token as the obfuscated account id, and the chosen offer', async () => {
        await nativeStorefront.buy({ productId: 'rerun.pro.monthly', displayPrice: '29,99 €', amount: 29.99, currency: 'EUR', trialDays: 3, offerToken: 'trial-token' }, TOKEN)
        expect(mockIap.requestPurchase).toHaveBeenCalledWith(expect.objectContaining({ type: 'subs', request: expect.objectContaining({ google: { skus: ['rerun.pro.monthly'], obfuscatedAccountId: TOKEN, subscriptionOffers: [{ sku: 'rerun.pro.monthly', offerToken: 'trial-token' }] } }) }))
    })

    it('never takes free days on the plan sold once the trial is spent', async () => {
        mockIap.fetchProducts.mockResolvedValue([{ ...monthly, id: 'rerun.pro.monthly.paid' }])
        expect((await nativeStorefront.products(['rerun.pro.monthly.paid'], { trialEligible: true }))['rerun.pro.monthly.paid']).toMatchObject({ trialDays: null, offerToken: 'base-token' })
    })

    it('replaces the level the account holds instead of opening a second subscription beside it', async () => {
        mockIap.getAvailablePurchases.mockResolvedValue([
            { productId: 'rerun.credit.1000', purchaseToken: 'credit', purchaseState: 'purchased' },
            { productId: 'rerun.pro.monthly', purchaseToken: 'plan-token', purchaseState: 'purchased' },
            { productId: 'rerun.linkedin.2', purchaseToken: 'linkedin-token', purchaseState: 'purchased' },
        ])
        await nativeStorefront.buy({ productId: 'rerun.linkedin.3', displayPrice: '29,97 €', amount: 29.97, currency: 'EUR', trialDays: null, offerToken: 'base' }, TOKEN)
        expect(mockIap.requestPurchase).toHaveBeenCalledWith(
            expect.objectContaining({
                request: expect.objectContaining({ google: expect.objectContaining({ skus: ['rerun.linkedin.3'], purchaseToken: 'linkedin-token', subscriptionProductReplacementParams: { oldProductId: 'rerun.linkedin.2', replacementMode: 'with-time-proration' } }) }),
            })
        )
        expect(await googleReplacement('rerun.linkedin.1')).toEqual({ purchaseToken: 'linkedin-token', subscriptionProductReplacementParams: { oldProductId: 'rerun.linkedin.2', replacementMode: 'deferred' } })
        expect(await googleReplacement('rerun.pro.yearly')).toMatchObject({ purchaseToken: 'plan-token', subscriptionProductReplacementParams: { replacementMode: 'with-time-proration' } })
        expect(await googleReplacement('rerun.storage.1')).toBeNull()
        expect(await googleReplacement('rerun.credit.2000')).toBeNull()
    })

    it('opens a new subscription where the account holds nothing of the group', async () => {
        mockIap.getAvailablePurchases.mockResolvedValue([{ productId: 'rerun.machine.medium', purchaseToken: 'waiting', purchaseState: 'pending' }])
        await nativeStorefront.buy({ productId: 'rerun.machine.large', displayPrice: '79,99 €', amount: 79.99, currency: 'EUR', trialDays: null, offerToken: 'base' }, TOKEN)
        const google = mockIap.requestPurchase.mock.calls[0][0].request.google
        expect(google.purchaseToken).toBeUndefined()
        expect(google.subscriptionProductReplacementParams).toBeUndefined()
    })

    it('sends the purchase token and its product to the hub as Google’s', async () => {
        const events = { onTransaction: jest.fn(), onPending: jest.fn(), onCancelled: jest.fn(), onError: jest.fn() }
        await nativeStorefront.connect(events)
        ;(mockIap.purchaseUpdatedListener.mock.calls[0][0] as (purchase: object) => void)({ productId: 'rerun.pro.monthly', purchaseToken: 'token-1', purchaseState: 'purchased' })
        expect(events.onTransaction.mock.calls[0][0].request).toEqual({ store: 'google', purchaseToken: 'token-1', productId: 'rerun.pro.monthly' })
    })

    it('opens the Google Play subscriptions of the app', async () => {
        await nativeStorefront.manage('rerun.pro.monthly')
        expect(mockIap.deepLinkToSubscriptions).toHaveBeenCalledWith({ skuAndroid: 'rerun.pro.monthly', packageNameAndroid: 'build.rerun.app' })
    })
})
