import { describe, expect, it } from 'vitest'

import { countryName } from './country-name'

describe('countryName', () => {
    it('names a country in the language asked for', () => {
        expect(countryName('DE', 'fr')).toBe('Allemagne')
        expect(countryName('DE', 'en')).toBe('Germany')
    })

    it('gives the code back rather than throwing on a code or a language it cannot read', () => {
        expect(countryName('not-a-country', 'fr')).toBe('not-a-country')
        expect(countryName('DE', 'not a locale')).toBe('DE')
    })
})
