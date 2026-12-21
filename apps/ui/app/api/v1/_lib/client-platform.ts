import { CLIENT_HEADER, STOREFRONT_HEADER, parseClientHeader, type ClientIdentity, type ClientPlatform } from '@rerun/contracts'

export function clientOf(req: Request): ClientIdentity | null {
    return parseClientHeader(req.headers.get(CLIENT_HEADER))
}

// Only the mobile app calls /api/v1, and the iOS builds from before the header send none.
export function appPlatformOf(req: Request): ClientPlatform {
    return clientOf(req)?.platform ?? 'ios'
}

// The storefront the app's store answers for, as an ISO 3166-1 alpha-3 code (`USA`). Null for a build
// that sends none, or anything that is not one.
export function storefrontOf(req: Request): string | null {
    const storefront = req.headers.get(STOREFRONT_HEADER)?.trim().toUpperCase()
    return storefront && /^[A-Z]{3}$/.test(storefront) ? storefront : null
}
