import { afterEach, describe, expect, it, vi } from 'vitest'
import { STORE_PRODUCTS, storeProduct, type StoreProvider } from '@rerun/contracts'

const billing = vi.hoisted(() => ({ enabled: true }))

vi.mock('@rerun/cloud/billing', () => ({
    get BILLING_ENABLED() {
        return billing.enabled
    },
}))

const { storeCreditGrant, storePlanInterval, storeProductIds, storeSells } = await import('./catalog')

const credit = (id: string) => {
    const product = storeProduct(id)
    if (product?.kind !== 'credit') throw new Error(`${id} is not a pack`)
    return product
}

// The prices the packs are listed at in each store (RER-1227) and the commission each store keeps
// (Apple's Small Business Program, Google's first year at 30 % on a one-time product).
const LIST_PRICES_USD: Record<StoreProvider, Record<string, number>> = {
    apple: { 'rerun.credit.1000': 11.99, 'rerun.credit.2000': 23.99, 'rerun.credit.5000': 58.99, 'rerun.credit.10000': 117.99 },
    google: { 'rerun.credit.1000': 14.99, 'rerun.credit.2000': 29.99, 'rerun.credit.5000': 72.99, 'rerun.credit.10000': 144.99 },
}
const COMMISSION: Record<StoreProvider, number> = { apple: 0.15, google: 0.3 }

// What the credit costs Rerun: ten dollars per thousand credits, the web's price.
const FLOOR_USD_PER_THOUSAND = 10

afterEach(() => {
    billing.enabled = true
    vi.unstubAllEnvs()
})

describe('the credit packs of the stores', () => {
    it('grant 1,000, 2,000, 5,000 and 10,000 credits, into the top-up', () => {
        const packs = STORE_PRODUCTS.filter(product => product.kind === 'credit').map(product => [product.id, storeCreditGrant(credit(product.id))])
        expect(packs).toEqual([
            ['rerun.credit.1000', { packs: 1, micros: 10_000_000 }],
            ['rerun.credit.2000', { packs: 2, micros: 20_000_000 }],
            ['rerun.credit.5000', { packs: 5, micros: 50_000_000 }],
            ['rerun.credit.10000', { packs: 10, micros: 100_000_000 }],
        ])
    })

    it.each(['apple', 'google'] as const)('leave Rerun at least the floor once %s keeps its share', provider => {
        for (const [id, price] of Object.entries(LIST_PRICES_USD[provider])) {
            const net = price * (1 - COMMISSION[provider])
            expect(net / (credit(id).credits / 1000), `${provider} ${id}`).toBeGreaterThanOrEqual(FLOOR_USD_PER_THOUSAND)
        }
    })
})

describe('storeProductIds', () => {
    it('lists the plan only when it may be bought', () => {
        expect(storeProductIds({ withPlan: true })).toEqual(expect.arrayContaining(STORE_PRODUCTS.filter(product => product.kind === 'plan').map(product => product.id)))
        expect(storeProductIds({ withPlan: false })).not.toContain('rerun.pro.monthly')
        expect(storeProductIds({ withPlan: false })).toContain('rerun.credit.1000')
    })

    it('leaves out Slack Pro and Telegram Pro, which the stores do not sell', () => {
        const ids = storeProductIds({ withPlan: true })
        expect(ids.filter(id => /slack|telegram/.test(id))).toEqual([])
        expect(ids).toContain('rerun.linkedin.1')
    })
})

describe('storePlanInterval', () => {
    it('reads the interval of a plan product, nothing of another', () => {
        expect(storePlanInterval('rerun.pro.yearly')).toBe('yearly')
        expect(storePlanInterval('rerun.machine.large')).toBeNull()
        expect(storePlanInterval(null)).toBeNull()
    })
})

describe('storeSells', () => {
    it('sells through a store once it is configured', () => {
        vi.stubEnv('APPLE_APP_APPLE_ID', '6825274993')
        vi.stubEnv('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON', JSON.stringify({ client_email: 'hub@rerun-test.iam.gserviceaccount.com', private_key: 'key' }))
        expect(storeSells('apple')).toBe(true)
        expect(storeSells('google')).toBe(true)
    })

    it('sells nothing through an unconfigured store', () => {
        vi.stubEnv('APPLE_APP_APPLE_ID', '')
        vi.stubEnv('APPLE_IAP_ACCEPT_XCODE', '')
        vi.stubEnv('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON', '')
        expect(storeSells('apple')).toBe(false)
        expect(storeSells('google')).toBe(false)
    })

    it('sells nothing on a self-hosted install, whatever its settings', () => {
        billing.enabled = false
        vi.stubEnv('APPLE_APP_APPLE_ID', '6825274993')
        expect(storeSells('apple')).toBe(false)
    })
})
