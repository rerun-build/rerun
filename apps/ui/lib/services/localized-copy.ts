import { isRecord } from '@rerun/contracts'

import type { Json } from '@/app/api/database.types'
import { contentSourceHash } from '@/lib/i18n/content-translation'

// `summary_i18n` and `can_i18n` of `services`: one sentence per language, with the hash of the English
// it was made from. A translation of an older English sentence is never served.
type ServiceCopyTranslation = { text: string; source: string }
export type ServiceCopyTranslations = Record<string, ServiceCopyTranslation>

export const serviceCopySource = (english: string) => contentSourceHash([english])

export function parseServiceCopyTranslations(value: Json | undefined): ServiceCopyTranslations {
    if (!isRecord(value)) return {}
    const translations: ServiceCopyTranslations = {}
    for (const [locale, translation] of Object.entries(value)) {
        if (!isRecord(translation)) continue
        const { text, source } = translation
        if (typeof text === 'string' && text.trim() && typeof source === 'string') translations[locale] = { text, source }
    }
    return translations
}

export function localizedServiceCopy(english: string, translations: Json | undefined, locale: string | null | undefined): string {
    if (!locale || !english.trim()) return english
    const translation = parseServiceCopyTranslations(translations)[locale]
    return translation && translation.source === serviceCopySource(english) ? translation.text : english
}

export function staleServiceCopyLocales(english: string, translations: Json | undefined, locales: readonly string[]): string[] {
    if (!english.trim()) return []
    const source = serviceCopySource(english)
    const parsed = parseServiceCopyTranslations(translations)
    return locales.filter(locale => parsed[locale]?.source !== source)
}
