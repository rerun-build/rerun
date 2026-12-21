import { storefrontOf } from '@/app/api/v1/_lib/client-platform'
import { BILLING_ENABLED } from '@rerun/cloud/billing'
import { US_STOREFRONT, type StoreProvider } from '@rerun/contracts'

// The app may point to the web's checkout beside the store's purchase in the United States only:
// Apple allows the link there since 2025, Google once the developer is enrolled in its external
// offers program for the US, which GOOGLE_PLAY_EXTERNAL_LINKS says.
export function storeWebCheckoutAllowed(req: Request, provider: StoreProvider): boolean {
    if (!BILLING_ENABLED || storefrontOf(req) !== US_STOREFRONT) return false
    return provider === 'apple' || process.env.GOOGLE_PLAY_EXTERNAL_LINKS === 'on'
}
