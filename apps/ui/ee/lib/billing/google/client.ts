import 'server-only'

import { androidpublisher, type androidpublisher_v3 } from '@googleapis/androidpublisher'
import { JWT } from 'google-auth-library'
import type { GooglePlayConfig } from './config'
import type { GoogleProductPurchase, GoogleSubscriptionPurchase } from './state'

const SCOPE = 'https://www.googleapis.com/auth/androidpublisher'

let cached: { key: string; client: androidpublisher_v3.Androidpublisher } | null = null

function publisher(config: GooglePlayConfig): androidpublisher_v3.Androidpublisher {
    // The settings are read anew on every request: the same account keeps the same client and its token.
    const key = `${config.serviceAccount.client_email}\n${config.serviceAccount.private_key}`
    if (cached?.key === key) return cached.client
    const auth = new JWT({ email: config.serviceAccount.client_email, key: config.serviceAccount.private_key, scopes: [SCOPE] })
    cached = { key, client: androidpublisher({ version: 'v3', auth }) }
    return cached.client
}

// A 404 is a token Google does not know, a 410 a purchase older than Google keeps: nothing to apply.
function isGone(err: unknown): boolean {
    const status = (err as { status?: number; code?: number }).status ?? (err as { code?: number }).code
    return status === 404 || status === 410
}

// The whole state of a subscription purchase, the plan or an option.
export async function fetchGoogleSubscription(config: GooglePlayConfig, purchaseToken: string): Promise<GoogleSubscriptionPurchase | null> {
    try {
        const { data } = await publisher(config).purchases.subscriptionsv2.get({ packageName: config.packageName, token: purchaseToken })
        return data
    } catch (err) {
        if (isGone(err)) return null
        throw err
    }
}

// The v2 API has no acknowledge: the v1 endpoint takes the subscription id beside the token.
export async function acknowledgeGoogleSubscription(config: GooglePlayConfig, purchaseToken: string, productId: string): Promise<void> {
    await publisher(config).purchases.subscriptions.acknowledge({ packageName: config.packageName, subscriptionId: productId, token: purchaseToken, requestBody: {} })
}

// A credit pack, a one-time product.
export async function fetchGoogleProduct(config: GooglePlayConfig, productId: string, purchaseToken: string): Promise<GoogleProductPurchase | null> {
    try {
        const { data } = await publisher(config).purchases.products.get({ packageName: config.packageName, productId, token: purchaseToken })
        return data
    } catch (err) {
        if (isGone(err)) return null
        throw err
    }
}

// Consuming acknowledges the pack and lets the same product be bought again. Only once the credit is
// granted: Google refunds a pack neither acknowledged nor consumed within three days.
export async function consumeGoogleProduct(config: GooglePlayConfig, productId: string, purchaseToken: string): Promise<void> {
    await publisher(config).purchases.products.consume({ packageName: config.packageName, productId, token: purchaseToken })
}
