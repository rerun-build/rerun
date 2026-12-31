import { isSelfServeWorkspaceCount, WHITE_LABEL_MIN_WORKSPACES, WHITE_LABEL_PRICE_RULE, WHITE_LABEL_TIERS, whiteLabelMonthlyCents, whiteLabelStripeTiers, whiteLabelWorkspaceCents } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

// Every client workspace pays the price the agency's count reaches (RER-434, RER-1833): the landing, the app
// and the Stripe price all read this one formula.
describe('white label pricing', () => {
    it.each([
        [5, 10_000],
        [9, 17_280],
        [10, 19_000],
        [11, 20_790],
        [20, 36_000],
        [60, 84_000],
        [100, 140_000],
    ])('%i workspaces cost %i cents a month', (workspaces, cents) => {
        expect(whiteLabelMonthlyCents(workspaces)).toBe(cents)
    })

    it('takes 20 cents off each workspace from 5 to 10', () => {
        expect([5, 6, 7, 8, 9, 10].map(workspaces => whiteLabelWorkspaceCents(workspaces))).toEqual([2000, 1980, 1960, 1940, 1920, 1900])
    })

    it('puts the slider stops a dollar apart, at $20, $19, $18, $17, $16, $15 and $14', () => {
        expect(WHITE_LABEL_TIERS.map(tier => tier.cents)).toEqual([2000, 1900, 1800, 1700, 1600, 1500, 1400])
    })

    it('never lowers the month when a workspace is added', () => {
        for (let workspaces = 5; workspaces < 120; workspaces++) expect(whiteLabelMonthlyCents(workspaces + 1)).toBeGreaterThan(whiteLabelMonthlyCents(workspaces))
    })

    it('never raises the price of a workspace when one is added', () => {
        for (let workspaces = 5; workspaces < 120; workspaces++) expect(whiteLabelWorkspaceCents(workspaces + 1)).toBeLessThanOrEqual(whiteLabelWorkspaceCents(workspaces))
    })

    it('bills under the minimum as the minimum', () => {
        expect(whiteLabelMonthlyCents(1)).toBe(whiteLabelMonthlyCents(5))
    })
})

// The landing tells the price as this rule (RER-659), so the rule has to be the formula.
describe('the price rule', () => {
    const rule = WHITE_LABEL_PRICE_RULE
    const drop = (workspaces: number) => whiteLabelWorkspaceCents(workspaces) - whiteLabelWorkspaceCents(workspaces + 1)

    it('reads $20 at 5, 20 cents less up to $19 at 10, then 10 cents less down to $14 from 60', () => {
        expect(rule).toEqual({ fromCents: 2000, firstStepCents: 20, breakAt: 10, breakCents: 1900, secondStepCents: 10, floorCents: 1400, floorFrom: 60 })
    })

    it('is the formula, count by count', () => {
        expect(whiteLabelWorkspaceCents(WHITE_LABEL_MIN_WORKSPACES)).toBe(rule.fromCents)
        expect(whiteLabelWorkspaceCents(rule.breakAt)).toBe(rule.breakCents)
        for (let workspaces = WHITE_LABEL_MIN_WORKSPACES; workspaces < rule.breakAt; workspaces++) expect(drop(workspaces)).toBe(rule.firstStepCents)
        for (let workspaces = rule.breakAt; workspaces < rule.floorFrom; workspaces++) expect(drop(workspaces)).toBe(rule.secondStepCents)
        expect(whiteLabelWorkspaceCents(rule.floorFrom - 1)).toBeGreaterThan(rule.floorCents)
        expect(whiteLabelWorkspaceCents(rule.floorFrom)).toBe(rule.floorCents)
        expect(whiteLabelWorkspaceCents(rule.floorFrom + 40)).toBe(rule.floorCents)
    })

    it('bills 15 workspaces $18.50 each, $277.50 a month', () => {
        expect(whiteLabelWorkspaceCents(15)).toBe(1850)
        expect(whiteLabelMonthlyCents(15)).toBe(27_750)
    })
})

describe('the Stripe volume tiers', () => {
    // What Stripe bills for a quantity: every unit at the tier the whole quantity falls in.
    const stripeBills = (quantity: number) => {
        const tier = whiteLabelStripeTiers().find(candidate => candidate.up_to === 'inf' || quantity <= candidate.up_to)!
        return quantity * tier.unit_amount
    }

    it('bill exactly the formula for every count the app sells, and beyond', () => {
        for (let workspaces = 5; workspaces <= 200; workspaces++) expect(stripeBills(workspaces)).toBe(whiteLabelMonthlyCents(workspaces))
    })

    it('rise one count at a time and end open', () => {
        const tiers = whiteLabelStripeTiers()
        expect(tiers).toHaveLength(WHITE_LABEL_PRICE_RULE.floorFrom - 5 + 1)
        expect(tiers.at(-1)).toEqual({ up_to: 'inf', unit_amount: 1400 })
        tiers.slice(0, -1).forEach((tier, index) => expect(tier.up_to).toBe(5 + index))
    })
})

describe('the self-serve bounds', () => {
    it('sell 5 to 100 workspaces, whole', () => {
        expect([4, 5, 100, 101, 10.5].map(isSelfServeWorkspaceCount)).toEqual([false, true, true, false, false])
    })
})
