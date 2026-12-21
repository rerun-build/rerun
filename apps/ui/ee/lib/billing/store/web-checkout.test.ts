import { STOREFRONT_HEADER } from '@rerun/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { storeWebCheckoutAllowed } from './web-checkout'

const billing = vi.hoisted(() => ({ enabled: true }))

vi.mock('@rerun/cloud/billing', () => ({
    get BILLING_ENABLED() {
        return billing.enabled
    },
}))

const from = (storefront?: string) => new Request('https://app.rerun.build/api/v1/billing/store/web-checkout', { headers: storefront ? { [STOREFRONT_HEADER]: storefront } : {} })

describe('the link to the web checkout from the app', () => {
    afterEach(() => {
        billing.enabled = true
        vi.unstubAllEnvs()
    })

    it('is offered on the App Store of the United States only', () => {
        expect(storeWebCheckoutAllowed(from('USA'), 'apple')).toBe(true)
        expect(storeWebCheckoutAllowed(from('usa'), 'apple')).toBe(true)
        expect(storeWebCheckoutAllowed(from('FRA'), 'apple')).toBe(false)
        expect(storeWebCheckoutAllowed(from(), 'apple')).toBe(false)
    })

    it('waits on Google Play for the enrolment in its external offers', () => {
        expect(storeWebCheckoutAllowed(from('USA'), 'google')).toBe(false)
        vi.stubEnv('GOOGLE_PLAY_EXTERNAL_LINKS', 'on')
        expect(storeWebCheckoutAllowed(from('USA'), 'google')).toBe(true)
        expect(storeWebCheckoutAllowed(from('CAN'), 'google')).toBe(false)
    })

    it('is never offered where nothing is sold', () => {
        billing.enabled = false
        expect(storeWebCheckoutAllowed(from('USA'), 'apple')).toBe(false)
    })
})
