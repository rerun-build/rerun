import { describe, expect, it } from 'vitest'

import { AFFILIATE_COMMISSION_PERCENT, affiliateCommissionCents } from './affiliate.js'
import { basePriceCents } from './billing.js'
import { WHITE_LABEL_MIN_WORKSPACES, whiteLabelMonthlyCents } from './white-label-pricing.js'

describe('affiliate commission', () => {
    it('gives the affiliate their share of each payment, to the cent', () => {
        expect(AFFILIATE_COMMISSION_PERCENT).toBe(30)
        expect(affiliateCommissionCents(2900)).toBe(870)
        expect(affiliateCommissionCents(27600)).toBe(8280)
        expect(affiliateCommissionCents(10000)).toBe(3000)
        expect(affiliateCommissionCents(1)).toBe(0)
    })

    it('earns on what the Pro plan and the smallest white label actually cost', () => {
        expect(affiliateCommissionCents(basePriceCents('monthly'))).toBe(870)
        expect(affiliateCommissionCents(basePriceCents('yearly'))).toBe(8280)
        expect(affiliateCommissionCents(whiteLabelMonthlyCents(WHITE_LABEL_MIN_WORKSPACES))).toBe(3000)
    })
})
