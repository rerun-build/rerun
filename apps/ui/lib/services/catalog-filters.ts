export type CatalogFilters = { directOnly: boolean; premiumOnly: boolean }

export const NO_CATALOG_FILTERS: CatalogFilters = { directOnly: false, premiumOnly: false }

// Whether an app of the catalog passes the filters: direct apps do not go through a third party, premium apps are the paid ones.
export function passesCatalogFilters(filters: CatalogFilters, app: { thirdParty: boolean; premium: boolean }): boolean {
    return !(filters.directOnly && app.thirdParty) && !(filters.premiumOnly && !app.premium)
}
