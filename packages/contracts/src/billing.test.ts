import { describe, expect, it } from 'vitest'
import { addonPriceCents, ADDON_KEYS, BASE_PLAN_CREDITS, basePriceCents, creditPriceCents, CREDITS_PER_PACK, legacyBasePriceCents, machinePriceCents, monthlyTotalCents, perMonthCents, planPriceCents, PLAN_PRICES_CENTS, TRIAL_CREDITS, trialEndDate, yearlyDiscountPercent, yearlySavingPercent, ZERO_QUANTITIES } from './billing.js'

const quantities = { linkedin_slot: 2, whatsapp_slot: 1, storage_pack: 1 }

describe('plan prices', () => {
    it('bills the base plan alone with no add-on and the included machine', () => {
        expect(planPriceCents(ZERO_QUANTITIES, 'monthly')).toBe(basePriceCents('monthly'))
        expect(planPriceCents(ZERO_QUANTITIES, 'yearly')).toBe(basePriceCents('yearly'))
        expect(machinePriceCents('small')).toBe(0)
        expect(machinePriceCents('small', 'yearly')).toBe(0)
    })

    it('adds every add-on at its quantity and the machine above the included size', () => {
        const monthly = PLAN_PRICES_CENTS.monthly
        expect(planPriceCents(quantities, 'monthly', 'medium')).toBe(monthly.base + machinePriceCents('medium') + 2 * monthly.linkedin_slot + monthly.whatsapp_slot + monthly.storage_pack)
        expect(monthlyTotalCents(quantities)).toBe(planPriceCents(quantities, 'monthly'))
    })

    it('brings a yearly invoice back to one month, rounded to the cent', () => {
        const yearly = planPriceCents(quantities, 'yearly', 'large')
        expect(perMonthCents(quantities, 'yearly', 'large')).toBe(Math.round(yearly / 12))
        expect(perMonthCents(quantities, 'monthly', 'large')).toBe(planPriceCents(quantities, 'monthly', 'large'))
        expect(perMonthCents(ZERO_QUANTITIES, 'yearly')).toBe(2300)
    })

    it('never promises more yearly saving than the base plan gives', () => {
        const exact = (1 - PLAN_PRICES_CENTS.yearly.base / (12 * PLAN_PRICES_CENTS.monthly.base)) * 100
        expect(yearlyDiscountPercent()).toBeLessThanOrEqual(exact)
        expect(yearlyDiscountPercent()).toBe(Math.floor(exact))
    })

    it('saves less on a plan whose add-ons carry no yearly discount', () => {
        expect(yearlySavingPercent(ZERO_QUANTITIES)).toBe(yearlyDiscountPercent())
        // $29 + 2 LinkedIn slots: $564 a year by the month, $492 by the year.
        expect(yearlySavingPercent({ ...ZERO_QUANTITIES, linkedin_slot: 2 })).toBe(12)
    })

    it('sells the same plan in euros, on its own figures', () => {
        expect(basePriceCents('monthly', 'eur')).toBe(2700)
        expect(basePriceCents('yearly', 'eur')).toBe(25800)
        expect(planPriceCents(quantities, 'monthly', 'medium', 'eur')).toBe(2700 + 1900 + 3 * 850 + 950)
        expect(perMonthCents(ZERO_QUANTITIES, 'yearly', 'small', 'eur')).toBe(2150)
        expect(yearlyDiscountPercent('eur')).toBe(yearlyDiscountPercent('usd'))
        for (const key of ADDON_KEYS) expect(addonPriceCents(key, 'yearly', 'eur')).toBe(12 * addonPriceCents(key, 'monthly', 'eur'))
    })

    it('prices a dollar of credit in the currency it is paid in', () => {
        expect(creditPriceCents(10)).toBe(1000)
        expect(creditPriceCents(10, 'eur')).toBe(950)
        expect(creditPriceCents(37, 'eur')).toBe(3515)
    })

    it('knows what a former base price costs in euros, and says nothing of one it never sold', () => {
        expect(legacyBasePriceCents(4900, 'usd')).toBe(4900)
        expect(legacyBasePriceCents(2400, 'eur')).toBe(2200)
        expect(legacyBasePriceCents(1234, 'eur')).toBeNull()
    })

    it('grants the credits of the trial, the plan and a pack at 100 credits to the dollar', () => {
        expect(TRIAL_CREDITS).toBe(350)
        expect(BASE_PLAN_CREDITS).toBe(500)
        expect(CREDITS_PER_PACK).toBe(1000)
    })

    it('ends a trial whole days after it starts', () => {
        expect(trialEndDate(new Date('2026-01-30T10:00:00Z')).toISOString()).toBe('2026-02-04T10:00:00.000Z')
    })
})
