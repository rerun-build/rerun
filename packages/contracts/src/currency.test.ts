import { describe, expect, it } from 'vitest'
import { currencyOf, preferredCurrency, suggestedCurrency } from './currency.js'

describe('the currency offered', () => {
    it('is the euro where people pay in euros', () => {
        for (const zone of ['Europe/Paris', 'Europe/Berlin', 'Europe/Madrid', 'Europe/Monaco']) expect(suggestedCurrency(zone)).toBe('eur')
    })

    it('is the dollar everywhere else, the rest of the EU included', () => {
        for (const zone of ['America/New_York', 'Europe/London', 'Europe/Zurich', 'Europe/Warsaw', 'Europe/Stockholm', '', null, undefined]) expect(suggestedCurrency(zone)).toBe('usd')
    })

    it('gives way to the one the person picked', () => {
        expect(preferredCurrency('usd', 'Europe/Paris')).toBe('usd')
        expect(preferredCurrency('eur', 'America/New_York')).toBe('eur')
        expect(preferredCurrency('gbp', 'Europe/Paris')).toBe('eur')
    })

    it('reads a currency Rerun does not sell in as dollars', () => {
        expect(currencyOf('eur')).toBe('eur')
        expect(currencyOf('gbp')).toBe('usd')
        expect(currencyOf(null)).toBe('usd')
    })
})
