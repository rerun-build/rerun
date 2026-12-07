import { describe, expect, it } from 'vitest'
import { isSelfServeWorkspaceCount, WHITE_LABEL_MIN_WORKSPACES, WHITE_LABEL_PRICE_RULE, WHITE_LABEL_SELF_SERVE_MAX, whiteLabelMonthlyCents, whiteLabelStripeTiers, whiteLabelTier, whiteLabelWorkspaceCents } from './white-label-pricing.js'

describe('white label price', () => {
    it('takes $1 off per workspace from $20 at 5 to $15 at 10, then 10 cents down to a $10 floor', () => {
        expect(whiteLabelWorkspaceCents(5)).toBe(2000)
        expect(whiteLabelWorkspaceCents(9)).toBe(1600)
        expect(whiteLabelWorkspaceCents(10)).toBe(1500)
        expect(whiteLabelWorkspaceCents(11)).toBe(1490)
        expect(whiteLabelWorkspaceCents(59)).toBe(1010)
        expect(whiteLabelWorkspaceCents(60)).toBe(1000)
        expect(whiteLabelWorkspaceCents(500)).toBe(1000)
        expect(WHITE_LABEL_PRICE_RULE.floorFrom).toBe(60)
    })

    it('bills at least the minimum count, every workspace at the price the count reaches', () => {
        expect(whiteLabelWorkspaceCents(1)).toBe(2000)
        expect(whiteLabelMonthlyCents(1)).toBe(WHITE_LABEL_MIN_WORKSPACES * 2000)
        expect(whiteLabelMonthlyCents(20)).toBe(20 * 1400)
    })

    it('places a count on the slider stop below it', () => {
        expect(whiteLabelTier(4)).toEqual({ from: 5, cents: 2000 })
        expect(whiteLabelTier(19)).toEqual({ from: 10, cents: 1500 })
        expect(whiteLabelTier(75)).toEqual({ from: 60, cents: 1000 })
    })

    it('sells alone only a whole count between the minimum and the self-serve ceiling', () => {
        expect(isSelfServeWorkspaceCount(WHITE_LABEL_MIN_WORKSPACES)).toBe(true)
        expect(isSelfServeWorkspaceCount(WHITE_LABEL_SELF_SERVE_MAX)).toBe(true)
        expect(isSelfServeWorkspaceCount(WHITE_LABEL_MIN_WORKSPACES - 1)).toBe(false)
        expect(isSelfServeWorkspaceCount(WHITE_LABEL_SELF_SERVE_MAX + 1)).toBe(false)
        expect(isSelfServeWorkspaceCount(7.5)).toBe(false)
    })

    it('writes one Stripe volume tier per count, the last one open, each at the price of its count', () => {
        const tiers = whiteLabelStripeTiers()
        expect(tiers).toHaveLength(WHITE_LABEL_SELF_SERVE_MAX - WHITE_LABEL_MIN_WORKSPACES + 1)
        expect(tiers[0]).toEqual({ up_to: WHITE_LABEL_MIN_WORKSPACES, unit_amount: 2000 })
        expect(tiers.at(-2)).toEqual({ up_to: WHITE_LABEL_SELF_SERVE_MAX - 1, unit_amount: 1010 })
        expect(tiers.at(-1)).toEqual({ up_to: 'inf', unit_amount: 1000 })
        for (const tier of tiers.slice(0, -1)) expect(tier.unit_amount).toBe(whiteLabelWorkspaceCents(tier.up_to as number))
    })
})
