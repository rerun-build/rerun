import { countryByCode, flagOf, formatAsTyped, internationalNumber, isPossibleNumber, searchCountries } from '@/lib/phone'

describe('phone helpers', () => {
    it('draws the flag of a country from its code', () => {
        expect(flagOf('fr')).toBe('🇫🇷')
    })

    it('formats the number as it is typed, in the national style of the country', () => {
        expect(formatAsTyped('0612345678', 'FR')).toBe('06 12 34 56 78')
    })

    it('shows the number the code went to in its international form', () => {
        expect(internationalNumber('06 12 34 56 78', 'FR')).toBe('+33 6 12 34 56 78')
    })

    it('stops a number too short to be one before the hub is asked', () => {
        expect(isPossibleNumber('06 12', 'FR')).toBe(false)
        expect(isPossibleNumber('06 12 34 56 78', 'FR')).toBe(true)
    })

    it('names the calling regions the ISO table leaves out, so they do not sort first as a bare code', () => {
        expect(countryByCode('AC').name).toBe('Ascension Island')
    })

    it('names the countries in the language of the app', () => {
        expect(countryByCode('DE', 'fr').name).toBe('Allemagne')
        expect(searchCountries('alema', 'es').map(country => country.code)).toContain('DE')
        expect(searchCountries('alema', 'pt').map(country => country.code)).toContain('DE')
        expect(countryByCode('FR', 'de').name).toBe('Frankreich')
        expect(countryByCode('DE', 'tr').name).toBe('Almanya')
        expect(countryByCode('AC', 'tr').name).toBe('Ascension Adası')
        expect(countryByCode('DE', 'ko').name).toBe('독일')
        expect(countryByCode('AC', 'ko').name).toBe('어센션섬')
        expect(countryByCode('DE', 'ro').name).toBe('Germania')
        expect(countryByCode('AC', 'ro').name).toBe('Insula Ascension')
        expect(countryByCode('DE', 'uk').name).toBe('Німеччина')
        expect(countryByCode('AC', 'uk').name).toBe('Острів Вознесіння')
        expect(countryByCode('DE', 'nl').name).toBe('Duitsland')
        expect(countryByCode('BE', 'nl').name).toBe('België')
        expect(countryByCode('AC', 'nl').name).toBe('Ascension')
        expect(countryByCode('DE', 'vi').name).toBe('Đức')
        expect(countryByCode('US', 'vi').name).toBe('Mỹ')
        expect(countryByCode('AC', 'vi').name).toBe('Đảo Ascension')
        expect(countryByCode('DE', 'ja').name).toBe('ドイツ')
        expect(countryByCode('AC', 'ja').name).toBe('アセンション島')
        expect(countryByCode('DE', 'it').name).toBe('Germania')
        expect(countryByCode('TW', 'it').name).toBe('Taiwan')
        expect(countryByCode('AC', 'it').name).toBe('Isola di Ascensione')
        expect(countryByCode('MM', 'it').name).toBe('Myanmar')
        expect(countryByCode('US', 'it').name).toBe('Stati Uniti')
        expect(countryByCode('DE', 'ru').name).toBe('Германия')
        expect(countryByCode('TW', 'ru').name).toBe('Тайвань')
        expect(countryByCode('AC', 'ru').name).toBe('Остров Вознесения')
        expect(countryByCode('RU', 'ru').name).toBe('Россия')
        expect(countryByCode('KR', 'ru').name).toBe('Южная Корея')
        expect(countryByCode('DE', 'bg').name).toBe('Германия')
        expect(countryByCode('BG', 'bg').name).toBe('България')
        expect(countryByCode('AC', 'bg').name).toBe('Остров Възнесение')
        expect(countryByCode('TA', 'bg').name).toBe('Тристан да Куня')
        expect(countryByCode('DE', 'sr').name).toBe('Немачка')
        expect(countryByCode('RS', 'sr').name).toBe('Србија')
        expect(countryByCode('CD', 'sr').name).toBe('Демократска Република Конго')
        expect(countryByCode('SZ', 'sr').name).toBe('Есватини')
        expect(countryByCode('AC', 'sr').name).toBe('Острво Асенсион')
        expect(countryByCode('TA', 'sr').name).toBe('Тристан да Куња')
        expect(countryByCode('DE', 'mk').name).toBe('Германија')
        expect(countryByCode('MK', 'mk').name).toBe('Северна Македонија')
        expect(countryByCode('SZ', 'mk').name).toBe('Есватини')
        expect(countryByCode('AC', 'mk').name).toBe('Остров Асенсион')
        expect(countryByCode('TA', 'mk').name).toBe('Тристан да Куња')
        expect(countryByCode('DE', 'cs').name).toBe('Německo')
        expect(countryByCode('CZ', 'cs').name).toBe('Česko')
        expect(countryByCode('US', 'cs').name).toBe('Spojené státy')
        expect(searchCountries('česko', 'cs').map(country => country.code)).toContain('CZ')
        expect(countryByCode('AC', 'cs').name).toBe('Ascension')
        expect(countryByCode('TA', 'cs').name).toBe('Tristan da Cunha')
        expect(countryByCode('DE', 'pl').name).toBe('Niemcy')
        expect(countryByCode('PL', 'pl').name).toBe('Polska')
        expect(countryByCode('AC', 'pl').name).toBe('Wyspa Wniebowstąpienia')
        expect(countryByCode('DE', 'id').name).toBe('Jerman')
        expect(countryByCode('SE', 'id').name).toBe('Swedia')
        expect(countryByCode('AC', 'id').name).toBe('Pulau Ascension')
    })

    it('names the countries in Traditional characters, the Taiwan way, for zh-TW', () => {
        expect(countryByCode('AU', 'zh-TW').name).toBe('澳洲')
        expect(countryByCode('IT', 'zh-TW').name).toBe('義大利')
        expect(countryByCode('TW', 'zh-TW').name).toBe('台灣')
        expect(countryByCode('AC', 'zh-TW').name).toBe('阿森松島')
        expect(countryByCode('HK', 'zh-TW').name).toBe('香港')
        expect(countryByCode('MO', 'zh-TW').name).toBe('澳門')
        expect(countryByCode('AU', 'zh').name).toBe('澳大利亚')
    })

    it('names the countries the Brazilian way, not the European one the ISO table ships', () => {
        expect(countryByCode('IR', 'pt').name).toBe('Irã')
        expect(countryByCode('CD', 'pt').name).toBe('República Democrática do Congo')
        expect(searchCountries('estôn', 'pt').map(country => country.code)).toContain('EE')
        expect(searchCountries('irão', 'pt')).toHaveLength(0)
    })

    it('names the countries in Japanese the way people type them, not by their official long names', () => {
        expect(countryByCode('CN', 'ja').name).toBe('中国')
        expect(countryByCode('SZ', 'ja').name).toBe('エスワティニ')
        expect(searchCountries('韓国', 'ja').map(country => country.code)).toContain('KR')
        expect(searchCountries('北朝鮮', 'ja').map(country => country.code)).toContain('KP')
    })

    it('finds a country by name, by calling code or by its code', () => {
        expect(searchCountries('franc').map(country => country.code)).toContain('FR')
        expect(searchCountries('+44').map(country => country.code)).toContain('GB')
        expect(searchCountries('de')[0]).toBeDefined()
    })
})
