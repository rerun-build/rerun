import { describe, expect, it } from 'vitest'
import { BASE_PLAN_CREDITS, basePriceCents, CREDITS_PER_PACK, machinePriceCents, monthlyTotalCents, perMonthCents, planPriceCents, PLAN_PRICES_CENTS, TRIAL_CREDITS, trialEndDate, yearlyDiscountPercent, yearlySavingPercent, ZERO_QUANTITIES } from './billing.js'

const quantities = { linkedin_slot: 2, whatsapp_slot: 1, slack_slot: 3, telegram_slot: 0, storage_pack: 1 }

describe('plan prices', () => {
    it('bills the base plan alone with no add-on and the included machine', () => {
        expect(planPriceCents(ZERO_QUANTITIES, 'monthly')).toBe(basePriceCents('monthly'))
        expect(planPriceCents(ZERO_QUANTITIES, 'yearly')).toBe(basePriceCents('yearly'))
        expect(machinePriceCents('small')).toBe(0)
        expect(machinePriceCents('small', 'yearly')).toBe(0)
    })

    it('adds every add-on at its quantity and the machine above the included size', () => {
        const monthly = PLAN_PRICES_CENTS.monthly
        expect(planPriceCents(quantities, 'monthly', 'medium')).toBe(monthly.base + machinePriceCents('medium') + 2 * monthly.linkedin_slot + monthly.whatsapp_slot + 3 * monthly.slack_slot + monthly.storage_pack)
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

    it('grants the credits of the trial, the plan and a pack at 100 credits to the dollar', () => {
        expect(TRIAL_CREDITS).toBe(350)
        expect(BASE_PLAN_CREDITS).toBe(500)
        expect(CREDITS_PER_PACK).toBe(1000)
    })

    it('ends a trial whole days after it starts', () => {
        expect(trialEndDate(new Date('2026-01-30T10:00:00Z')).toISOString()).toBe('2026-02-04T10:00:00.000Z')
    })
})
