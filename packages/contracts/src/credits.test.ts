import { describe, expect, it } from 'vitest'
import { creditsFromMicros, creditsFromUsd, creditTone, formatCredits, formatCreditsLabel, MICROS_PER_CREDIT } from './credits.js'

describe('credits', () => {
    it('counts 100 credits to the dollar, rounded to the nearest credit', () => {
        expect(creditsFromUsd(1)).toBe(100)
        expect(creditsFromUsd(3.5)).toBe(350)
        expect(creditsFromUsd(0.004)).toBe(0)
        expect(creditsFromUsd(0.005)).toBe(1)
    })

    it('reads micro-dollars of the ledger as credits', () => {
        expect(creditsFromMicros(1_000_000)).toBe(100)
        expect(creditsFromMicros(MICROS_PER_CREDIT)).toBe(1)
        expect(creditsFromMicros(4_999)).toBe(0)
        expect(creditsFromMicros(5_000)).toBe(1)
    })

    it('reads a balance orange under a quarter of its credit, red under a tenth', () => {
        expect(creditTone(500, 1000)).toBe('ok')
        expect(creditTone(249, 1000)).toBe('low')
        expect(creditTone(99, 1000)).toBe('critical')
        expect(creditTone(0, 1000)).toBe('out')
        expect(creditTone(50, 0)).toBe('ok')
    })

    it('shows a cost under one credit as "<1", never as a free "0"', () => {
        expect(formatCredits(1)).toBe('<1')
        expect(formatCredits(MICROS_PER_CREDIT - 1)).toBe('<1')
        expect(formatCredits(0)).toBe('0')
    })

    it('groups the digits of the locale', () => {
        expect(formatCredits(1250 * MICROS_PER_CREDIT)).toBe('1,250')
        expect(formatCredits(1250 * MICROS_PER_CREDIT, 'de')).toBe('1.250')
        expect(formatCredits(12.6 * MICROS_PER_CREDIT)).toBe('13')
    })

    it('names the unit in English for a model, singular for one credit or less', () => {
        expect(formatCreditsLabel(MICROS_PER_CREDIT)).toBe('1 credit')
        expect(formatCreditsLabel(1)).toBe('<1 credit')
        expect(formatCreditsLabel(0)).toBe('0 credits')
        expect(formatCreditsLabel(2500 * MICROS_PER_CREDIT)).toBe('2,500 credits')
    })
})
