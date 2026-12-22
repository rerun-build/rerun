export type CatalogFilters = { directOnly: boolean; premiumOnly: boolean }

export const NO_CATALOG_FILTERS: CatalogFilters = { directOnly: false, premiumOnly: false }

// Whether an app of the catalog passes the filters: direct apps do not go through a third party, premium apps are the paid ones.
export function passesCatalogFilters(filters: CatalogFilters, app: { thirdParty: boolean; premium: boolean }): boolean {
    return !(filters.directOnly && app.thirdParty) && !(filters.premiumOnly && !app.premium)
}

// A paid app (LinkedIn Pro, sold by the slot) or an app sold per call on the Rerun credit (X): both carry the Pro badge.
export function isPremiumApp(app: { paidApp?: unknown; usagePrice?: unknown; creditSold?: boolean }): boolean {
    return !!app.paidApp || !!app.usagePrice || !!app.creditSold
}
