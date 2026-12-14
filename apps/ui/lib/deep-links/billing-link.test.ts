import { describe, expect, it } from 'vitest'

import { billingLinkOf } from './billing-link'

describe('billingLinkOf', () => {
    it('reads the four values the app and its emails write', () => {
        expect(billingLinkOf('success')).toBe('checkout_success')
        expect(billingLinkOf('cancel')).toBe('checkout_cancel')
        expect(billingLinkOf('1')).toBe('plans')
        expect(billingLinkOf('storage')).toBe('storage')
        expect(billingLinkOf('referrals')).toBe('referrals')
    })

    it('ignores a missing or unknown value', () => {
        expect(billingLinkOf(null)).toBeNull()
        expect(billingLinkOf('')).toBeNull()
        expect(billingLinkOf('0')).toBeNull()
        expect(billingLinkOf('constructor')).toBeNull()
    })
})
