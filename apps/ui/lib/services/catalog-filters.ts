import { appNeedsSlot } from '@rerun/contracts'

import { appOfService } from '@/lib/apps/catalog'

export type CatalogFilters = { directOnly: boolean; premiumOnly: boolean }

export const NO_CATALOG_FILTERS: CatalogFilters = { directOnly: false, premiumOnly: false }

// Whether an app of the catalog passes the filters: direct apps do not go through a third party, premium apps are the paid ones.
export function passesCatalogFilters(filters: CatalogFilters, app: { thirdParty: boolean; premium: boolean }): boolean {
    return !(filters.directOnly && app.thirdParty) && !(filters.premiumOnly && !app.premium)
}

// An app sold by the slot (LinkedIn Pro) or per call on the Rerun credit (X): both carry the Pro badge.
export function isPremiumApp(app: { slug: string; usagePrice?: unknown; creditSold?: boolean }): boolean {
    const own = appOfService(app.slug)
    return (!!own && appNeedsSlot(own)) || !!app.usagePrice || !!app.creditSold
}
