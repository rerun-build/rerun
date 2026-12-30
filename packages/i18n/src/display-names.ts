import macedonianNames from './macedonian-names.json'

type NameType = 'region' | 'language'

// Chrome has no Macedonian name for a country nor a language and answers in English. The table holds the
// names Node writes, so a page reads the same on the server and in the browser. It is kept out of
// `macedonian-intl.ts`, which every page loads.
function macedonian(type: NameType): Pick<Intl.DisplayNames, 'of'> {
    const names: Partial<Record<string, string>> = macedonianNames[type]
    const english = new Intl.DisplayNames(['en'], { type })
    return { of: code => names[code] ?? english.of(code) }
}

/** The names of the countries or of the languages in a locale, English for one the locale does not name. */
export function displayNames(locale: string, type: NameType): Pick<Intl.DisplayNames, 'of'> {
    if (locale === 'mk' && Intl.DisplayNames.supportedLocalesOf(locale).length === 0) return macedonian(type)
    return new Intl.DisplayNames([locale, 'en'], { type })
}
