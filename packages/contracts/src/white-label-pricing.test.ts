import { describe, expect, it } from 'vitest'
import { isSelfServeWorkspaceCount, tieredMonthlyCents, tieredWorkspaceCents, WHITE_LABEL_MIN_WORKSPACES, WHITE_LABEL_PRICE_RULE, WHITE_LABEL_SELF_SERVE_MAX, WHITE_LABEL_SLIDER_MAX, whiteLabelAppsPriceCents, whiteLabelMonthlyCents, whiteLabelPriceRule, whiteLabelSliderCount, whiteLabelSliderPosition, whiteLabelSliderStep, whiteLabelStripeTiers, whiteLabelTier, whiteLabelWorkspaceCents, type WhiteLabelStripeTier } from './white-label-pricing.js'

describe('white label price', () => {
    it('takes 20 cents off per workspace from $20 at 5 to $19 at 10, then 10 cents down to a $14 floor', () => {
        expect(whiteLabelWorkspaceCents(5)).toBe(2000)
        expect(whiteLabelWorkspaceCents(9)).toBe(1920)
        expect(whiteLabelWorkspaceCents(10)).toBe(1900)
        expect(whiteLabelWorkspaceCents(11)).toBe(1890)
        expect(whiteLabelWorkspaceCents(59)).toBe(1410)
        expect(whiteLabelWorkspaceCents(60)).toBe(1400)
        expect(whiteLabelWorkspaceCents(500)).toBe(1400)
        expect(WHITE_LABEL_PRICE_RULE.floorFrom).toBe(60)
    })

    it('bills at least the minimum count, every workspace at the price the count reaches', () => {
        expect(whiteLabelWorkspaceCents(1)).toBe(2000)
        expect(whiteLabelMonthlyCents(1)).toBe(WHITE_LABEL_MIN_WORKSPACES * 2000)
        expect(whiteLabelMonthlyCents(20)).toBe(20 * 1800)
    })

    it('places a count on the slider stop below it', () => {
        expect(whiteLabelTier(4)).toEqual({ from: 5, cents: 2000 })
        expect(whiteLabelTier(19)).toEqual({ from: 10, cents: 1900 })
        expect(whiteLabelTier(75)).toEqual({ from: 60, cents: 1400 })
    })

    it('spreads the tiers evenly along the slider, a count in between rounded to the nearest workspace', () => {
        expect(WHITE_LABEL_SLIDER_MAX).toBe(60)
        expect([0, 5, 10, 15, 60, 65].map(whiteLabelSliderCount)).toEqual([5, 8, 10, 15, 60, 60])
        expect([5, 8, 60, 100].map(whiteLabelSliderPosition)).toEqual([0, 6, 60, 60])
    })

    it('moves the slider by one workspace when a keyboard step rounds back to the count it left', () => {
        expect(whiteLabelSliderStep(11, 10)).toBe(11)
        expect(whiteLabelSliderStep(3, 7)).toBe(6)
    })

    it('steps back one workspace at a time from past the last tier, and lands where it is dragged', () => {
        expect(whiteLabelSliderStep(59, 80)).toBe(79)
        expect(whiteLabelSliderStep(59, 60)).toBe(59)
        expect(whiteLabelSliderStep(40, 80)).toBe(40)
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
        expect(tiers).toHaveLength(WHITE_LABEL_PRICE_RULE.floorFrom - WHITE_LABEL_MIN_WORKSPACES + 1)
        expect(tiers[0]).toEqual({ up_to: WHITE_LABEL_MIN_WORKSPACES, unit_amount: 2000 })
        expect(tiers.at(-2)).toEqual({ up_to: WHITE_LABEL_PRICE_RULE.floorFrom - 1, unit_amount: 1410 })
        expect(tiers.at(-1)).toEqual({ up_to: 'inf', unit_amount: 1400 })
        for (const tier of tiers.slice(0, -1)) expect(tier.unit_amount).toBe(whiteLabelWorkspaceCents(tier.up_to as number))
    })
})

describe('white label price in euros', () => {
    it('follows the same steps from 19 to 13 euros', () => {
        expect([5, 10, 60, 500].map(count => whiteLabelWorkspaceCents(count, 'eur'))).toEqual([1900, 1800, 1300, 1300])
        expect(whiteLabelPriceRule('eur').floorFrom).toBe(WHITE_LABEL_PRICE_RULE.floorFrom)
    })

    it('writes its Stripe tiers at the counts of the dollar ones, which Stripe requires', () => {
        expect(whiteLabelStripeTiers('eur').map(tier => tier.up_to)).toEqual(whiteLabelStripeTiers().map(tier => tier.up_to))
    })

    it('sells both apps for less than the two apart', () => {
        for (const interval of ['monthly', 'yearly'] as const) {
            expect(whiteLabelAppsPriceCents('pack', interval, 'eur')).toBeLessThan(whiteLabelAppsPriceCents('mobile', interval, 'eur') + whiteLabelAppsPriceCents('desktop', interval, 'eur'))
        }
    })
})

describe('the price of a count on the tiers of a Stripe price', () => {
    it('is the formula on the tiers the formula writes', () => {
        const tiers = whiteLabelStripeTiers()
        for (let workspaces = 1; workspaces <= 200; workspaces++) {
            expect(tieredWorkspaceCents(tiers, workspaces)).toBe(whiteLabelWorkspaceCents(workspaces))
            expect(tieredMonthlyCents(tiers, workspaces)).toBe(whiteLabelMonthlyCents(workspaces))
        }
    })

    it('keeps the grid an agency subscribed on', () => {
        const older: WhiteLabelStripeTier[] = [
            { up_to: 5, unit_amount: 2000 },
            { up_to: 10, unit_amount: 1500 },
            { up_to: 'inf', unit_amount: 1000 },
        ]
        expect(tieredWorkspaceCents(older, 3)).toBe(2000)
        expect(tieredMonthlyCents(older, 3)).toBe(5 * 2000)
        expect(tieredMonthlyCents(older, 10)).toBe(10 * 1500)
        expect(tieredMonthlyCents(older, 40)).toBe(40 * 1000)
    })

    it('reads a flat price as one open tier', () => {
        expect(tieredMonthlyCents([{ up_to: 'inf', unit_amount: 1200 }], 12)).toBe(12 * 1200)
    })
})
