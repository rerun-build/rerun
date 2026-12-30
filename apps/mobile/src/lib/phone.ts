import { DEFAULT_LOCALE, type Locale } from '@rerun/i18n'
import countries from 'i18n-iso-countries'
import arabic from 'i18n-iso-countries/langs/ar.json'
import bulgarian from 'i18n-iso-countries/langs/bg.json'
import czech from 'i18n-iso-countries/langs/cs.json'
import german from 'i18n-iso-countries/langs/de.json'
import english from 'i18n-iso-countries/langs/en.json'
import spanish from 'i18n-iso-countries/langs/es.json'
import french from 'i18n-iso-countries/langs/fr.json'
import hebrew from 'i18n-iso-countries/langs/he.json'
import indonesian from 'i18n-iso-countries/langs/id.json'
import italian from 'i18n-iso-countries/langs/it.json'
import japanese from 'i18n-iso-countries/langs/ja.json'
import korean from 'i18n-iso-countries/langs/ko.json'
import macedonian from 'i18n-iso-countries/langs/mk.json'
import malay from 'i18n-iso-countries/langs/ms.json'
import dutch from 'i18n-iso-countries/langs/nl.json'
import polish from 'i18n-iso-countries/langs/pl.json'
import portuguese from 'i18n-iso-countries/langs/pt.json'
import romanian from 'i18n-iso-countries/langs/ro.json'
import russian from 'i18n-iso-countries/langs/ru.json'
import serbian from 'i18n-iso-countries/langs/sr.json'
import turkish from 'i18n-iso-countries/langs/tr.json'
import ukrainian from 'i18n-iso-countries/langs/uk.json'
import vietnamese from 'i18n-iso-countries/langs/vi.json'
import chinese from 'i18n-iso-countries/langs/zh.json'
import { getLocales } from 'expo-localization'
import taiwanese from './countries-zh-TW.json'
import { AsYouType, getCountries, getCountryCallingCode, getExampleNumber, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/min'
import mobileExamples from 'libphonenumber-js/mobile/examples'

countries.registerLocale(english)
countries.registerLocale(french)
countries.registerLocale(spanish)
countries.registerLocale(portuguese)
countries.registerLocale(german)
countries.registerLocale(turkish)
countries.registerLocale(arabic)
countries.registerLocale(chinese)
// i18n-iso-countries only has the Simplified names: these come from the CLDR names of zh-TW.
countries.registerLocale(taiwanese)
countries.registerLocale(hebrew)
countries.registerLocale(korean)
countries.registerLocale(romanian)
countries.registerLocale(ukrainian)
countries.registerLocale(russian)
countries.registerLocale(bulgarian)
countries.registerLocale(serbian)
countries.registerLocale(macedonian)
countries.registerLocale(czech)
countries.registerLocale(polish)
countries.registerLocale(indonesian)
countries.registerLocale(malay)
countries.registerLocale(japanese)
// The Dutch, Vietnamese and Italian lists put the official name first ("Bondsrepubliek Duitsland", "Hợp chủng
// quốc Hoa Kỳ", "Repubblica di Cina"): the picker shows the everyday one.
function withEverydayNames({ locale, countries: names }: { locale: string; countries: Record<string, string | string[]> }) {
    return { locale, countries: Object.fromEntries(Object.entries(names).map(([code, name]) => [code, Array.isArray(name) ? name[1] : name])) }
}
countries.registerLocale(withEverydayNames(dutch))
countries.registerLocale(withEverydayNames(vietnamese))
countries.registerLocale(withEverydayNames(italian))

export type PhoneCountry = { code: CountryCode; name: string; callingCode: string; flag: string }

const FALLBACK_COUNTRY: CountryCode = 'US'

// Hermes has no Intl.DisplayNames, so the names come from a table rather than from the platform.
export const flagOf = (code: string) => String.fromCodePoint(...[...code.toUpperCase()].map(letter => 0x1f1e6 + letter.charCodeAt(0) - 65))

// Calling regions of their own that the ISO table does not list as countries.
const MISSING_NAMES: Record<Locale, Partial<Record<CountryCode, string>>> = {
    en: { AC: 'Ascension Island', TA: 'Tristan da Cunha' },
    fr: { AC: 'Île de l’Ascension', TA: 'Tristan da Cunha' },
    es: { AC: 'Isla Ascensión', TA: 'Tristán de Acuña' },
    pt: { AC: 'Ilha de Ascensão', TA: 'Tristão da Cunha' },
    de: { AC: 'Ascension', TA: 'Tristan da Cunha' },
    tr: { AC: 'Ascension Adası', TA: 'Tristan da Cunha' },
    ar: { AC: 'جزيرة أسنشين', TA: 'تريستان دا كونا' },
    zh: { AC: '阿森松岛', TA: '特里斯坦-达库尼亚' },
    'zh-TW': { AC: '阿森松島', TA: '特里斯坦達庫尼亞群島' },
    he: { AC: 'האי אסנשן', TA: 'טריסטן דה קונה' },
    ko: { AC: '어센션섬', TA: '트리스탄다쿠냐' },
    ro: { AC: 'Insula Ascension', TA: 'Tristan da Cunha' },
    uk: { AC: 'Острів Вознесіння', TA: 'Тристан-да-Кунья' },
    nl: { AC: 'Ascension', TA: 'Tristan da Cunha' },
    vi: { AC: 'Đảo Ascension', TA: 'Tristan da Cunha' },
    ja: { AC: 'アセンション島', TA: 'トリスタン・ダ・クーニャ' },
    it: { AC: 'Isola di Ascensione', TA: 'Tristan da Cunha' },
    ru: { AC: 'Остров Вознесения', TA: 'Тристан-да-Кунья' },
    bg: { AC: 'Остров Възнесение', TA: 'Тристан да Куня' },
    sr: { AC: 'Острво Асенсион', TA: 'Тристан да Куња' },
    mk: { AC: 'Остров Асенсион', TA: 'Тристан да Куња' },
    cs: { AC: 'Ascension', TA: 'Tristan da Cunha' },
    pl: { AC: 'Wyspa Wniebowstąpienia', TA: 'Tristan da Cunha' },
    id: { AC: 'Pulau Ascension', TA: 'Tristan da Cunha' },
    ms: { AC: 'Pulau Ascension', TA: 'Tristan da Cunha' },
}

// Where the i18n-iso-countries name is not the one people type: it only has European Portuguese, so
// these are the names Brazil writes differently, its Japanese list gives the official long names, and
// its Italian one glues two names for Myanmar and keeps the official one for the United States, and
// its Russian one keeps the official names of Russia, China and the two Koreas.
// Its Serbian one has the former name of Eswatini and tells the two Congos apart by their capital.
// Its Macedonian one does the same for the Congos, and has the former names of Eswatini and Cape Verde.
// Its Czech one keeps the official names of Czechia and the United States.
// Its Indonesian one leaves some names in English or misspelt.
// Its Malay one has former or official names.
const REGIONAL_NAMES: Partial<Record<Locale, Partial<Record<CountryCode, string>>>> = {
    it: { MM: 'Myanmar', US: 'Stati Uniti' },
    mk: { CD: 'Демократска Република Конго', CG: 'Република Конго', CV: 'Кабо Верде', HK: 'Хонг Конг', SZ: 'Есватини', TL: 'Тимор Лесте' },
    cs: { CZ: 'Česko', US: 'Spojené státy' },
    ru: { CN: 'Китай', KP: 'Северная Корея', KR: 'Южная Корея', RU: 'Россия' },
    sr: { CD: 'Демократска Република Конго', CG: 'Република Конго', SZ: 'Есватини' },
    id: {
        AF: 'Afganistan',
        AX: 'Kepulauan Aland',
        BN: 'Brunei',
        BQ: 'Belanda Karibia',
        BY: 'Belarus',
        CF: 'Republik Afrika Tengah',
        CG: 'Republik Kongo',
        DZ: 'Aljazair',
        ET: 'Etiopia',
        FK: 'Kepulauan Falkland',
        FM: 'Mikronesia',
        FR: 'Prancis',
        GB: 'Inggris Raya',
        GF: 'Guyana Prancis',
        GT: 'Guatemala',
        IM: 'Pulau Man',
        IO: 'Wilayah Inggris di Samudra Hindia',
        LT: 'Lituania',
        LU: 'Luksemburg',
        MA: 'Maroko',
        MF: 'Saint Martin',
        MV: 'Maladewa',
        PF: 'Polinesia Prancis',
        SE: 'Swedia',
        SX: 'Sint Maarten',
        TC: 'Kepulauan Turks dan Caicos',
        TL: 'Timor Leste',
        VC: 'Saint Vincent dan Grenadine',
        VG: 'Kepulauan Virgin Britania Raya',
        VI: 'Kepulauan Virgin Amerika Serikat',
        VN: 'Vietnam',
        WF: 'Wallis dan Futuna',
    },
    ms: { CI: 'Côte d’Ivoire', CV: 'Cabo Verde', HK: 'Hong Kong', MK: 'Macedonia Utara', MM: 'Myanmar', MO: 'Macau', TR: 'Türkiye' },
    ja: {
        BN: 'ブルネイ',
        BO: 'ボリビア',
        CN: '中国',
        IR: 'イラン',
        KP: '北朝鮮',
        KR: '韓国',
        LA: 'ラオス',
        MD: 'モルドバ',
        RU: 'ロシア',
        SY: 'シリア',
        SZ: 'エスワティニ',
        VE: 'ベネズエラ',
    },
    pt: {
        AM: 'Armênia',
        BA: 'Bósnia e Herzegovina',
        BF: 'Burquina Faso',
        BH: 'Barein',
        BJ: 'Benin',
        CD: 'República Democrática do Congo',
        CG: 'República do Congo',
        CX: 'Ilha Christmas',
        CZ: 'Tchéquia',
        DJ: 'Djibuti',
        EE: 'Estônia',
        GL: 'Groenlândia',
        HK: 'Hong Kong',
        IR: 'Irã',
        KE: 'Quênia',
        KN: 'São Cristóvão e Névis',
        KW: 'Kuwait',
        KY: 'Ilhas Cayman',
        LV: 'Letônia',
        MC: 'Mônaco',
        MG: 'Madagascar',
        MK: 'Macedônia do Norte',
        MO: 'Macau',
        MS: 'Montserrat',
        MU: 'Maurício',
        MW: 'Malaui',
        NC: 'Nova Caledônia',
        PL: 'Polônia',
        PM: 'São Pedro e Miquelão',
        QA: 'Catar',
        RO: 'Romênia',
        SC: 'Seicheles',
        SI: 'Eslovênia',
        SX: 'Sint Maarten',
        TJ: 'Tadjiquistão',
        TM: 'Turcomenistão',
        TT: 'Trinidad e Tobago',
        VA: 'Cidade do Vaticano',
        VN: 'Vietnã',
        YE: 'Iêmen',
    },
}

const countriesByLocale = new Map<Locale, PhoneCountry[]>()

function countryName(code: CountryCode, locale: Locale): string {
    return REGIONAL_NAMES[locale]?.[code] ?? countries.getName(code, locale) ?? MISSING_NAMES[locale][code] ?? countries.getName(code, 'en') ?? code
}

// The countries named in the app's language, in that language's alphabetical order.
export function phoneCountries(locale: Locale = DEFAULT_LOCALE): PhoneCountry[] {
    let list = countriesByLocale.get(locale)
    if (!list) {
        list = getCountries()
            .map(code => ({ code, name: countryName(code, locale), callingCode: getCountryCallingCode(code), flag: flagOf(code) }))
            .sort((a, b) => a.name.localeCompare(b.name, locale))
        countriesByLocale.set(locale, list)
    }
    return list
}

const KNOWN = new Set<string>(getCountries())

export function countryByCode(code: CountryCode, locale: Locale = DEFAULT_LOCALE): PhoneCountry {
    const list = phoneCountries(locale)
    return list.find(country => country.code === code) ?? list[0]
}

export function deviceCountry(): CountryCode {
    const region = getLocales()[0]?.regionCode?.toUpperCase()
    return region && KNOWN.has(region) ? (region as CountryCode) : FALLBACK_COUNTRY
}

export const formatAsTyped = (input: string, country: CountryCode) => new AsYouType(country).input(input)

export const examplePlaceholder = (country: CountryCode) => getExampleNumber(country, mobileExamples)?.formatNational() ?? ''

// Possible, not valid: the hub has the last word, and a number a carrier added last month must not be
// stopped by the copy of the metadata this build carries.
export const isPossibleNumber = (input: string, country: CountryCode) => parsePhoneNumberFromString(input, country)?.isPossible() ?? false

// The number as the hub stores it (`+33612345678`), null until it reads as one.
export const e164Number = (input: string, country: CountryCode): string | null => {
    const parsed = parsePhoneNumberFromString(input, country)
    return parsed?.isPossible() ? parsed.number : null
}

export const internationalNumber = (input: string, country: CountryCode) => parsePhoneNumberFromString(input, country)?.formatInternational() ?? input

export function searchCountries(query: string, locale: Locale = DEFAULT_LOCALE): PhoneCountry[] {
    const needle = query.trim().toLocaleLowerCase(locale).replace(/^\+/, '')
    const list = phoneCountries(locale)
    if (!needle) return list
    return list.filter(country => country.name.toLocaleLowerCase(locale).includes(needle) || country.callingCode.startsWith(needle) || country.code.toLowerCase() === needle)
}
