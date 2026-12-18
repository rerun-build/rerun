import { describe, expect, it } from 'vitest'

import { localizedServiceCopy, parseServiceCopyTranslations, serviceCopySource, staleServiceCopyLocales } from './localized-copy'

const english = 'Read, sort and send emails from your Gmail inbox.'

describe('localizedServiceCopy', () => {
    it('serves the translation made from the current English', () => {
        const translations = { fr: { text: 'Lire, trier et envoyer des e-mails.', source: serviceCopySource(english) } }
        expect(localizedServiceCopy(english, translations, 'fr')).toBe('Lire, trier et envoyer des e-mails.')
    })

    it('falls back to English when the translation was made from an older sentence', () => {
        const translations = { fr: { text: 'Ancienne phrase.', source: serviceCopySource('An older sentence.') } }
        expect(localizedServiceCopy(english, translations, 'fr')).toBe(english)
    })

    it('keeps the English without a locale, for a language not translated, or for an empty sentence', () => {
        const translations = { fr: { text: 'Lire.', source: serviceCopySource(english) } }
        expect(localizedServiceCopy(english, translations, null)).toBe(english)
        expect(localizedServiceCopy(english, translations, 'de')).toBe(english)
        expect(localizedServiceCopy('', translations, 'fr')).toBe('')
    })
})

describe('parseServiceCopyTranslations', () => {
    it('drops what is not a translation', () => {
        expect(parseServiceCopyTranslations({ fr: { text: 'ok', source: 'abc' }, de: { text: '', source: 'abc' }, es: 'nope', it: { text: 'x' } })).toEqual({ fr: { text: 'ok', source: 'abc' } })
        expect(parseServiceCopyTranslations(null)).toEqual({})
    })
})

describe('staleServiceCopyLocales', () => {
    it('lists the languages missing or made from another English', () => {
        const translations = { fr: { text: 'Lire.', source: serviceCopySource(english) }, de: { text: 'Alt.', source: 'old' } }
        expect(staleServiceCopyLocales(english, translations, ['fr', 'de', 'es'])).toEqual(['de', 'es'])
    })

    it('has nothing to translate for an empty sentence', () => {
        expect(staleServiceCopyLocales('  ', {}, ['fr'])).toEqual([])
    })
})
