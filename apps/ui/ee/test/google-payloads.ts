import { DAY_MS } from '@rerun/contracts'

import type { GoogleProductPurchase, GoogleSubscriptionPurchase } from '@/ee/lib/billing/google/state'

export const TEST_GOOGLE_PRODUCT_ID = 'rerun.pro.monthly'
export const TEST_GOOGLE_ACCOUNT_TOKEN = '0b8f2d2c-1f6e-4a52-9c2e-5f7d3f1c9a10'
export const TEST_PUSH_AUDIENCE = 'https://app.rerun.build/api/webhooks/google-play'
export const TEST_PUSH_SERVICE_ACCOUNT = 'play-rtdn-push@rerun-test.iam.gserviceaccount.com'

export const TEST_GOOGLE_CONFIG = {
    packageName: 'build.rerun.app',
    serviceAccount: { client_email: 'rerun-hub-play@rerun-test.iam.gserviceaccount.com', private_key: 'test' },
    pushAudience: TEST_PUSH_AUDIENCE,
    pushServiceAccount: TEST_PUSH_SERVICE_ACCOUNT,
}

// purchases.subscriptionsv2.get for the plan, in its free days by default.
export function googlePurchase(overrides: Partial<GoogleSubscriptionPurchase> = {}, line: Record<string, unknown> = {}, now = Date.now()): GoogleSubscriptionPurchase {
    return {
        kind: 'androidpublisher#subscriptionPurchaseV2',
        startTime: new Date(now).toISOString(),
        regionCode: 'US',
        subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
        acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING',
        externalAccountIdentifiers: { obfuscatedExternalAccountId: TEST_GOOGLE_ACCOUNT_TOKEN },
        lineItems: [
            {
                productId: TEST_GOOGLE_PRODUCT_ID,
                expiryTime: new Date(now + 3 * DAY_MS).toISOString(),
                autoRenewingPlan: { autoRenewEnabled: true },
                offerDetails: { basePlanId: 'monthly', offerId: 'free-days' },
                offerPhase: { freeTrial: {} },
                ...line,
            },
        ],
        ...overrides,
    }
}

// The first paid month after the free days, or an option bought without any (`productId`).
export function googlePaidPurchase(overrides: Partial<GoogleSubscriptionPurchase> = {}, now = Date.now(), productId = TEST_GOOGLE_PRODUCT_ID): GoogleSubscriptionPurchase {
    return googlePurchase(
        { acknowledgementState: 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED', ...overrides },
        { productId, expiryTime: new Date(now + 30 * DAY_MS).toISOString(), offerPhase: { basePrice: {} }, offerDetails: { basePlanId: 'monthly' }, latestSuccessfulOrderId: 'GPA.3333-1111-2222-44444' },
        now,
    )
}

// purchases.products.get for a credit pack, paid and still to be consumed.
export function googleProduct(overrides: Partial<GoogleProductPurchase> = {}): GoogleProductPurchase {
    return {
        kind: 'androidpublisher#productPurchase',
        purchaseState: 0,
        consumptionState: 0,
        acknowledgementState: 0,
        orderId: 'GPA.3333-5555-6666-77777',
        obfuscatedExternalAccountId: TEST_GOOGLE_ACCOUNT_TOKEN,
        regionCode: 'US',
        ...overrides,
    }
}

export function pushBody(notification: object, messageId = 'msg-1') {
    return {
        message: { data: Buffer.from(JSON.stringify({ version: '1.0', packageName: 'build.rerun.app', eventTimeMillis: String(Date.now()), ...notification })).toString('base64'), messageId, publishTime: new Date().toISOString() },
        subscription: 'projects/rerun-test/subscriptions/play-rtdn-prod',
    }
}
