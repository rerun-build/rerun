import { describe, expect, it } from 'vitest'
import { preferredLanguage, shownLanguage } from './language'

const request = (headers: Record<string, string>) => new Headers(headers)

describe('shownLanguage', () => {
    // RER-463: the app picked up French from the device's cookie while Chrome put English first.
    it('names the language the app is shown in, the device choice before the browser', () => {
        expect(shownLanguage(request({ cookie: 'sb-x-auth-token=abc; NEXT_LOCALE=fr; other=1', 'accept-language': 'en-US,en;q=0.9,fr;q=0.8' }))).toBe('French')
        expect(shownLanguage(request({ cookie: 'NEXT_LOCALE=zh-TW' }))).toBe('Traditional Chinese (Taiwan)')
        expect(shownLanguage(request({ cookie: 'NEXT_LOCALE=ko' }))).toBe('Korean')
        expect(shownLanguage(request({ cookie: 'NEXT_LOCALE=ro' }))).toBe('Romanian')
        expect(shownLanguage(request({ cookie: 'NEXT_LOCALE=uk' }))).toBe('Ukrainian')
        expect(shownLanguage(request({ cookie: 'NEXT_LOCALE=nl' }))).toBe('Dutch')
        expect(shownLanguage(request({ cookie: 'NEXT_LOCALE=vi' }))).toBe('Vietnamese')
        expect(shownLanguage(request({ cookie: 'NEXT_LOCALE=ja' }))).toBe('Japanese')
        expect(shownLanguage(request({ cookie: 'NEXT_LOCALE=it' }))).toBe('Italian')
        expect(shownLanguage(request({ cookie: 'NEXT_LOCALE=ru' }))).toBe('Russian')
        expect(shownLanguage(request({ cookie: 'NEXT_LOCALE=bg' }))).toBe('Bulgarian')
        expect(shownLanguage(request({ cookie: 'NEXT_LOCALE=sr' }))).toBe('Serbian (Cyrillic)')
        expect(shownLanguage(request({ cookie: 'NEXT_LOCALE=mk' }))).toBe('Macedonian')
        expect(shownLanguage(request({ cookie: 'NEXT_LOCALE=cs' }))).toBe('Czech')
        expect(shownLanguage(request({ cookie: 'NEXT_LOCALE=pl' }))).toBe('Polish')
        expect(shownLanguage(request({ cookie: 'NEXT_LOCALE=id' }))).toBe('Indonesian')
        expect(shownLanguage(request({ cookie: 'NEXT_LOCALE=ms' }))).toBe('Malay')
    })

    it('falls back on the browser when the device chose nothing it has a pack for', () => {
        expect(shownLanguage(request({ 'accept-language': 'es-ES,es;q=0.9' }))).toBe('Spanish')
        expect(shownLanguage(request({ cookie: 'NEXT_LOCALE=xx', 'accept-language': 'de' }))).toBe('German')
        expect(shownLanguage(request({ cookie: 'MY_NEXT_LOCALE=fr', 'accept-language': 'de' }))).toBe('German')
    })

    // A browser language with no pack is not the one the app is shown in.
    it('skips a browser language the app has no pack for, as the app does', () => {
        expect(shownLanguage(request({ 'accept-language': 'sv-SE,sv;q=0.9,fr;q=0.8' }))).toBe('French')
        expect(shownLanguage(request({ 'accept-language': 'sv,en' }))).toBe('English')
        expect(shownLanguage(request({ 'accept-language': 'sv' }))).toBe('English')
    })

    it('has no guess when neither says', () => {
        expect(shownLanguage(request({}))).toBeNull()
    })
})

describe('preferredLanguage', () => {
    it('names the first language of the header in English, ignoring the region and the weight', () => {
        expect(preferredLanguage('fr-FR,fr;q=0.9,en;q=0.8')).toBe('French')
        expect(preferredLanguage(' de;q=0.7 , en')).toBe('German')
    })

    it('names Chinese with the script of its pack, and a language without a pack all the same', () => {
        expect(preferredLanguage('zh-TW,zh;q=0.9')).toBe('Traditional Chinese (Taiwan)')
        expect(preferredLanguage('zh-HK')).toBe('Traditional Chinese (Taiwan)')
        expect(preferredLanguage('zh-CN')).toBe('Simplified Chinese')
        expect(preferredLanguage('sv-SE')).toBe('Swedish')
        expect(preferredLanguage('ko-KR,ko;q=0.9')).toBe('Korean')
        expect(preferredLanguage('ro-RO,ro;q=0.9')).toBe('Romanian')
        expect(preferredLanguage('uk-UA,uk;q=0.9')).toBe('Ukrainian')
        expect(preferredLanguage('nl-NL,nl;q=0.9')).toBe('Dutch')
        expect(preferredLanguage('vi-VN,vi;q=0.9')).toBe('Vietnamese')
        expect(preferredLanguage('ja-JP,ja;q=0.9')).toBe('Japanese')
        expect(preferredLanguage('it-IT,it;q=0.9')).toBe('Italian')
        expect(preferredLanguage('ru-RU,ru;q=0.9')).toBe('Russian')
        expect(preferredLanguage('bg-BG,bg;q=0.9')).toBe('Bulgarian')
        expect(preferredLanguage('sr-RS,sr;q=0.9')).toBe('Serbian (Cyrillic)')
        expect(preferredLanguage('mk-MK,mk;q=0.9')).toBe('Macedonian')
        expect(preferredLanguage('cs-CZ,cs;q=0.9')).toBe('Czech')
        expect(preferredLanguage('pl-PL,pl;q=0.9')).toBe('Polish')
        expect(preferredLanguage('id-ID,id;q=0.9')).toBe('Indonesian')
        expect(preferredLanguage('ms-MY,ms;q=0.9')).toBe('Malay')
    })

    it('skips empty entries', () => {
        expect(preferredLanguage(', ,es')).toBe('Spanish')
    })

    it('has no guess without a header or with a malformed tag', () => {
        expect(preferredLanguage(null)).toBeNull()
        expect(preferredLanguage(undefined)).toBeNull()
        expect(preferredLanguage('')).toBeNull()
        expect(preferredLanguage('!!')).toBeNull()
    })
})
