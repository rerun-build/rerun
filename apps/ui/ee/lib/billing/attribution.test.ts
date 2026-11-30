import { beforeEach, describe, expect, it, vi } from 'vitest'
import { attributionMetadata } from './attribution'

const cookieJar = new Map<string, string>()

vi.mock('next/headers', () => ({
    cookies: async () => ({ get: (name: string) => (cookieJar.has(name) ? { value: cookieJar.get(name) } : undefined) }),
}))

describe('attributionMetadata', () => {
    beforeEach(() => cookieJar.clear())

    it('carries the four UTMs the buyer first arrived with', async () => {
        cookieJar.set(
            'rr_attribution',
            JSON.stringify({ utm_source: 'meta', utm_medium: 'paid', utm_campaign: 'self-serve-test', utm_content: 'meta-founders-v1', referrer_domain: 'facebook.com' })
        )
        expect(await attributionMetadata()).toEqual({ utm_source: 'meta', utm_medium: 'paid', utm_campaign: 'self-serve-test', utm_content: 'meta-founders-v1' })
    })

    it('stays empty for a visitor who arrived without a UTM', async () => {
        expect(await attributionMetadata()).toEqual({})
    })

    it('leaves out the UTMs that are missing or blank', async () => {
        cookieJar.set('rr_attribution', JSON.stringify({ utm_source: 'landing_hero_cta', utm_campaign: '  ' }))
        expect(await attributionMetadata()).toEqual({ utm_source: 'landing_hero_cta' })
    })

    it('ignores a cookie that is not the JSON the browser writes', async () => {
        cookieJar.set('rr_attribution', 'not-json')
        expect(await attributionMetadata()).toEqual({})
        cookieJar.set('rr_attribution', JSON.stringify(['meta']))
        expect(await attributionMetadata()).toEqual({})
        cookieJar.set('rr_attribution', JSON.stringify({ utm_source: 42 }))
        expect(await attributionMetadata()).toEqual({})
    })

    // Stripe refuses a metadata value over 500 characters, which would fail the whole checkout.
    it('cuts a value to what Stripe accepts', async () => {
        cookieJar.set('rr_attribution', JSON.stringify({ utm_content: 'x'.repeat(800) }))
        expect((await attributionMetadata()).utm_content).toHaveLength(500)
    })
})
