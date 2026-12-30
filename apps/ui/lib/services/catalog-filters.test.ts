import { describe, expect, it } from 'vitest'

import { NO_CATALOG_FILTERS, isPremiumApp, passesCatalogFilters } from '@/lib/services/catalog-filters'

const composioApp = { thirdParty: true, premium: false }
const directApp = { thirdParty: false, premium: false }
const paidApp = { thirdParty: false, premium: true }

describe('passesCatalogFilters', () => {
    it('keeps every app with no filter', () => {
        expect([composioApp, directApp, paidApp].every(app => passesCatalogFilters(NO_CATALOG_FILTERS, app))).toBe(true)
    })

    it('hides the apps that go through a third party with Direct', () => {
        const filters = { directOnly: true, premiumOnly: false }
        expect(passesCatalogFilters(filters, composioApp)).toBe(false)
        expect(passesCatalogFilters(filters, directApp)).toBe(true)
        expect(passesCatalogFilters(filters, paidApp)).toBe(true)
    })

    it('keeps only the paid apps with Premium', () => {
        const filters = { directOnly: false, premiumOnly: true }
        expect(passesCatalogFilters(filters, composioApp)).toBe(false)
        expect(passesCatalogFilters(filters, directApp)).toBe(false)
        expect(passesCatalogFilters(filters, paidApp)).toBe(true)
    })

    it('combines both', () => {
        const filters = { directOnly: true, premiumOnly: true }
        expect(passesCatalogFilters(filters, { thirdParty: true, premium: true })).toBe(false)
        expect(passesCatalogFilters(filters, paidApp)).toBe(true)
    })
})

describe('isPremiumApp', () => {
    it('counts the slot apps and the apps sold per call on the credit, nothing else', () => {
        expect(isPremiumApp({ slug: 'linkedin-pro' })).toBe(true)
        expect(isPremiumApp({ slug: 'x', usagePrice: { operation: 'post', billedMicros: 18_750 } })).toBe(true)
        expect(isPremiumApp({ slug: 'x', creditSold: true })).toBe(true)
        expect(isPremiumApp({ slug: 'gmail' })).toBe(false)
        expect(isPremiumApp({ slug: 'slack-pro' })).toBe(false)
    })
})
