import { displayNames } from '@rerun/i18n/display-names'

type RegionNames = ReturnType<typeof displayNames>

// The name of a country in the person's language, English when the browser has none for that language.
// Web only: the mobile app runs on Hermes, which has no Intl.DisplayNames.
const namesByLocale = new Map<string, RegionNames | null>()

function regionNames(locale: string): RegionNames | null {
    if (!namesByLocale.has(locale)) {
        try {
            namesByLocale.set(locale, displayNames(locale, 'region'))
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
