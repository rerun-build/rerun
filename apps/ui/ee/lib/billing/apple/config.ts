import 'server-only'

// What the hub needs to sell through Apple In-App Purchase. The products are the catalogue of
// STORE_PRODUCTS, the same ids in App Store Connect: only the app is configured here. Without the
// app's Apple id the production App Store is not offered and the app hears `not_sold`. The In-App
// Purchase key (issuer, key id, private key) is only needed by the App Store Server API, which the
// hourly sweep reads; purchases and notifications are verified without it.
export type AppleIapConfig = {
    bundleId: string
    // Null on a local hub that only accepts Xcode's StoreKit testing.
    appAppleId: number | null
    // Transactions signed by Xcode's local StoreKit testing, which no Apple certificate signs. Only
    // ever honoured outside production, for a simulator run against a local hub.
    acceptXcode: boolean
}

export type AppleServerApiKey = { issuerId: string; keyId: string; privateKey: string }

export function appleIapConfig(env: NodeJS.ProcessEnv = process.env): AppleIapConfig | null {
    const bundleId = env.APPLE_IAP_BUNDLE_ID?.trim() || 'build.rerun.app'
    const appleId = Number(env.APPLE_APP_APPLE_ID)
    const appAppleId = Number.isInteger(appleId) && appleId > 0 ? appleId : null
    const acceptXcode = env.APPLE_IAP_ACCEPT_XCODE === '1' && env.NODE_ENV !== 'production'
    if (!appAppleId && !acceptXcode) return null
    return { bundleId, appAppleId, acceptXcode }
}

// The key arrives from the panel with its line breaks escaped, the way every PEM in the env does.
export function appleServerApiKey(env: NodeJS.ProcessEnv = process.env): AppleServerApiKey | null {
    const issuerId = env.APPLE_IAP_ISSUER_ID?.trim()
    const keyId = env.APPLE_IAP_KEY_ID?.trim()
    const privateKey = env.APPLE_IAP_PRIVATE_KEY?.replace(/\\n/g, '\n').trim()
    if (!issuerId || !keyId || !privateKey) return null
    return { issuerId, keyId, privateKey }
}
