import { describe, expect, it } from 'vitest'
import { TEST_GOOGLE_ACCOUNT_TOKEN, TEST_GOOGLE_PRODUCT_ID, googlePaidPurchase, googleProduct, googlePurchase } from '@/ee/test/google-payloads'
import { googleConsumable, googleSubscriptionState, needsAcknowledgement, needsConsumption } from './state'

const NOW = Date.parse('2026-12-20T10:00:00Z')
const DAY = 86_400_000
const at = (ms: number) => new Date(ms).toISOString()
const read = (purchase: ReturnType<typeof googlePurchase>, now = NOW, options = {}) => googleSubscriptionState('token-1', purchase, new Date(now), options)

describe('googleSubscriptionState', () => {
    it('reads the free days as a trial (SUBSCRIPTION_PURCHASED, offerPhase.freeTrial)', () => {
        expect(read(googlePurchase({}, {}, NOW))).toEqual({
            provider: 'google',
            subscriptionId: 'token-1',
            replacesSubscriptionId: null,
            accountToken: TEST_GOOGLE_ACCOUNT_TOKEN,
            environment: 'production',
            productId: TEST_GOOGLE_PRODUCT_ID,
            status: 'trialing',
            trialStartedAt: at(NOW),
            trialEndsAt: at(NOW + 3 * DAY),
            periodEnd: at(NOW + 3 * DAY),
            cancelAt: null,
            paid: false,
            revoked: false,
        })
    })

    it('reads the first paid month as active and paid (SUBSCRIPTION_RENEWED)', () => {
        expect(read(googlePaidPurchase({}, NOW + 3 * DAY), NOW + 4 * DAY)).toMatchObject({ status: 'active', paid: true, trialEndsAt: null, periodEnd: at(NOW + 33 * DAY) })
    })

    it('keeps access to the end of the period once auto-renewal is off (SUBSCRIPTION_CANCELED)', () => {
        const canceled = googlePurchase({ subscriptionState: 'SUBSCRIPTION_STATE_CANCELED' }, { autoRenewingPlan: { recurringPrice: { currencyCode: 'EUR', units: '33', nanos: 990_000_000 } } }, NOW)
        expect(read(canceled, NOW + DAY)).toMatchObject({ status: 'trialing', cancelAt: at(NOW + 3 * DAY) })
        expect(read(canceled, NOW + 4 * DAY)).toMatchObject({ status: 'canceled', cancelAt: null })
    })

    it('reads the grace period and the account hold as past_due (SUBSCRIPTION_IN_GRACE_PERIOD, SUBSCRIPTION_ON_HOLD)', () => {
        expect(read(googlePaidPurchase({ subscriptionState: 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD' }, NOW))?.status).toBe('past_due')
        expect(read(googlePaidPurchase({ subscriptionState: 'SUBSCRIPTION_STATE_ON_HOLD' }, NOW))?.status).toBe('past_due')
    })

    it('reads an expiry, and a pause that should never happen, as over (SUBSCRIPTION_EXPIRED, SUBSCRIPTION_PAUSED)', () => {
        expect(read(googlePaidPurchase({ subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED' }, NOW - 40 * DAY))?.status).toBe('canceled')
        expect(read(googlePaidPurchase({ subscriptionState: 'SUBSCRIPTION_STATE_PAUSED' }, NOW))?.status).toBe('canceled')
    })

    it('reads a refund as canceled and revoked (SUBSCRIPTION_REVOKED, voided purchase)', () => {
        expect(read(googlePaidPurchase({ subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED' }, NOW), NOW, { revoked: true })).toMatchObject({ status: 'canceled', revoked: true, paid: false })
    })

    it('grants nothing while a payment is pending', () => {
        expect(read(googlePurchase({ subscriptionState: 'SUBSCRIPTION_STATE_PENDING' }))).toBeNull()
        expect(read(googlePurchase({ subscriptionState: 'SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED' }))).toBeNull()
    })

    it('names the purchase a change of level replaces, and a test purchase', () => {
        expect(read(googlePaidPurchase({ linkedPurchaseToken: 'token-0', testPurchase: {} }, NOW, 'rerun.whatsapp.2'))).toMatchObject({ replacesSubscriptionId: 'token-0', environment: 'test', productId: 'rerun.whatsapp.2' })
    })
})

describe('needsAcknowledgement', () => {
    it('asks for the acknowledgement Google refunds a purchase without', () => {
        expect(needsAcknowledgement(googlePurchase())).toBe(true)
        expect(needsAcknowledgement(googlePaidPurchase())).toBe(false)
    })
})

describe('googleConsumable', () => {
    it('reads a paid pack still to be consumed', () => {
        const purchase = googleProduct()
        expect(googleConsumable('pack-token', 'rerun.credit.2000', purchase)).toEqual({
            provider: 'google',
            transactionId: 'pack-token',
            productId: 'rerun.credit.2000',
            accountToken: TEST_GOOGLE_ACCOUNT_TOKEN,
            environment: 'production',
            pending: false,
            revoked: false,
        })
        expect(needsConsumption(purchase)).toBe(true)
        expect(needsConsumption(googleProduct({ consumptionState: 1 }))).toBe(false)
    })

    it('reads a pending payment, a cancelled pack and a tester purchase', () => {
        expect(googleConsumable('t', 'rerun.credit.1000', googleProduct({ purchaseState: 2 })).pending).toBe(true)
        expect(googleConsumable('t', 'rerun.credit.1000', googleProduct({ purchaseState: 1 })).revoked).toBe(true)
        expect(googleConsumable('t', 'rerun.credit.1000', googleProduct({ purchaseType: 0 })).environment).toBe('test')
    })
})
