// The name of a country in the person's language, English when the browser has none for that language.
// Web only: the mobile app runs on Hermes, which has no Intl.DisplayNames.
const namesByLocale = new Map<string, Intl.DisplayNames | null>()

function regionNames(locale: string): Intl.DisplayNames | null {
    if (!namesByLocale.has(locale)) {
        try {
            namesByLocale.set(locale, new Intl.DisplayNames([locale, 'en'], { type: 'region' }))
        } catch {
            namesByLocale.set(locale, null)
        }
    }
    return namesByLocale.get(locale) ?? null
}

export function countryName(country: string, locale: string): string {
    try {
        return regionNames(locale)?.of(country) ?? country
    } catch {
        return country
    }
}
