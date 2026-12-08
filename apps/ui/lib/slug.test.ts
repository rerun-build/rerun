import { engineSlug, slugify } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

describe('slugify', () => {
    it('strips diacritics and punctuation into kebab-case', () => {
        expect(slugify('Café Richard & Co.')).toBe('cafe-richard-co')
        expect(slugify('  --  ')).toBe('')
    })

    it('cuts at maxLength without leaving a trailing dash', () => {
        expect(slugify('a'.repeat(80), { maxLength: 64 }).length).toBe(64)
        expect(slugify(`${'a'.repeat(63)} b`, { maxLength: 64 })).toBe('a'.repeat(63))
    })
})

describe('engineSlug', () => {
    it('transliterates accented letters instead of dropping them to a separator', () => {
        expect(engineSlug("Changelog Clém — récap + angles d'annonce")).toBe('changelog-clem-recap-angles-d-annonce')
        expect(engineSlug('Veille SEO — été')).toBe('veille-seo-ete')
        expect(engineSlug('Résumé quotidien')).toBe('resume-quotidien')
    })

    it('leaves plain ascii names untouched', () => {
        expect(engineSlug('weekly seo audit')).toBe('weekly-seo-audit')
    })

    it('trims separators and caps the length', () => {
        expect(engineSlug('  !! hello !!  ')).toBe('hello')
        expect(engineSlug('a'.repeat(80))).toHaveLength(64)
    })

    it('drops the capitals a symbol decomposes into, as the folders already on disk do', () => {
        expect(engineSlug('Acme™ weekly digest')).toBe('acme-weekly-digest')
        expect(engineSlug('Rapport №5')).toBe('rapport-o5')
        expect(engineSlug('Météo 25℃')).toBe('meteo-25')
        expect(slugify('Acme™ weekly digest')).toBe('acmetm-weekly-digest')
    })

    it('keeps the dash a cut at 64 leaves, as the folders already on disk do', () => {
        expect(engineSlug(`${'a'.repeat(63)} b`)).toBe(`${'a'.repeat(63)}-`)
    })
})
