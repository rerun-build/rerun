import { nullIfEmpty, slugifyExpertName } from '@rerun/ui/experts/options'
import { describe, expect, it } from 'vitest'

describe('nullIfEmpty', () => {
    it('stores a blank field as null', () => {
        expect(nullIfEmpty('')).toBeNull()
        expect(nullIfEmpty('   ')).toBeNull()
        expect(nullIfEmpty(undefined)).toBeNull()
        expect(nullIfEmpty(null)).toBeNull()
    })

    it('keeps a filled field, trimmed', () => {
        expect(nullIfEmpty('  Paris ')).toBe('Paris')
    })
})

describe('slugifyExpertName', () => {
    it('slugs a name and caps it at 60 characters', () => {
        expect(slugifyExpertName('Zoé Lefèvre Studio')).toBe('zoe-lefevre-studio')
        expect(slugifyExpertName('a'.repeat(80))).toHaveLength(60)
    })
})
