import { DEFAULT_LOCALE, matchLocale, type Locale } from '@rerun/i18n'

// Hermes ships Intl.Collator, DateTimeFormat and NumberFormat, not PluralRules, and every `{count,
// plural, ...}` message needs it. The packs' languages have cardinal rules that fit in a few lines
// (CLDR): this stands in for the platform until Hermes has its own.
type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other'

const MILLION = 1_000_000

function slavicOneOrFew(digits: number): 'one' | 'few' | null {
    const units = digits % 10
    const hundreds = digits % 100
    if (units === 1 && hundreds !== 11) return 'one'
    return units >= 2 && units <= 4 && (hundreds < 12 || hundreds > 14) ? 'few' : null
}

function cardinal(locale: Locale, value: number): PluralCategory {
    const absolute = Math.abs(value)
    const integer = Number.isInteger(absolute)
    const largeRound = integer && absolute !== 0 && absolute % MILLION === 0
    if (locale === 'fr' || locale === 'pt') {
        if (Math.floor(absolute) === 0 || Math.floor(absolute) === 1) return 'one'
        return largeRound ? 'many' : 'other'
    }
    if (locale === 'es' || locale === 'it') {
        if (absolute === 1) return 'one'
        return largeRound ? 'many' : 'other'
    }
    if (locale === 'zh' || locale === 'zh-TW' || locale === 'ko' || locale === 'vi' || locale === 'ja' || locale === 'id' || locale === 'ms') return 'other'
    if (locale === 'ar') {
        if (!integer) return 'other'
        const hundreds = absolute % 100
        if (absolute === 0) return 'zero'
        if (absolute === 1) return 'one'
        if (absolute === 2) return 'two'
        if (hundreds >= 3 && hundreds <= 10) return 'few'
        if (hundreds >= 11) return 'many'
        return 'other'
    }
    if (locale === 'ro') {
        if (!integer) return 'few'
        if (absolute === 1) return 'one'
        const hundreds = absolute % 100
        return absolute === 0 || (hundreds >= 1 && hundreds <= 19) ? 'few' : 'other'
    }
    if (locale === 'uk' || locale === 'ru') {
        return integer ? (slavicOneOrFew(absolute) ?? 'many') : 'other'
    }
    if (locale === 'sr') {
        const [whole, fraction = ''] = String(absolute).split('.')
        return slavicOneOrFew(Number(fraction || whole)) ?? 'other'
    }
    if (locale === 'mk') {
        // The last digit of the whole number, or of the decimals when there are some: 1, 21, 0.1, 1.1.
        const digits = String(absolute).split('.')[1] ?? String(absolute)
        return digits.endsWith('1') && !digits.endsWith('11') ? 'one' : 'other'
    }
    if (locale === 'cs') {
        if (!integer) return 'many'
        if (absolute === 1) return 'one'
        return absolute >= 2 && absolute <= 4 ? 'few' : 'other'
    }
    if (locale === 'pl') {
        if (!integer) return 'other'
        if (absolute === 1) return 'one'
        const units = absolute % 10
        const hundreds = absolute % 100
        return units >= 2 && units <= 4 && (hundreds < 12 || hundreds > 14) ? 'few' : 'many'
    }
    if (locale === 'he') {
        if (absolute === 1 && integer) return 'one'
        if (Math.floor(absolute) === 0 && !integer) return 'one'
        return absolute === 2 && integer ? 'two' : 'other'
    }
    return absolute === 1 && integer ? 'one' : 'other'
}

const CARDINAL_CATEGORIES: Partial<Record<Locale, PluralCategory[]>> = {
    fr: ['one', 'many', 'other'],
    pt: ['one', 'many', 'other'],
    es: ['one', 'many', 'other'],
    it: ['one', 'many', 'other'],
    ar: ['zero', 'one', 'two', 'few', 'many', 'other'],
    he: ['one', 'two', 'other'],
    zh: ['other'],
    'zh-TW': ['other'],
    ko: ['other'],
    ja: ['other'],
    ro: ['one', 'few', 'other'],
    uk: ['one', 'few', 'many', 'other'],
    ru: ['one', 'few', 'many', 'other'],
    sr: ['one', 'few', 'other'],
    cs: ['one', 'few', 'many', 'other'],
    pl: ['one', 'few', 'many', 'other'],
    vi: ['other'],
    id: ['other'],
    ms: ['other'],
}

const ORDINAL_CATEGORIES: Partial<Record<Locale, PluralCategory[]>> = { en: ['one', 'two', 'few', 'other'], fr: ['one', 'other'], ro: ['one', 'other'], vi: ['one', 'other'], mk: ['one', 'two', 'many', 'other'], ms: ['one', 'other'] }

function ordinal(locale: Locale, value: number): PluralCategory {
    if (locale === 'fr' || locale === 'ro' || locale === 'vi' || locale === 'ms') return value === 1 ? 'one' : 'other'
    if (locale !== 'en' && locale !== 'mk') return 'other'
    const tens = value % 100
    if (value % 10 === 1 && tens !== 11) return 'one'
    if (value % 10 === 2 && tens !== 12) return 'two'
    if (locale === 'mk') return (value % 10 === 7 && tens !== 17) || (value % 10 === 8 && tens !== 18) ? 'many' : 'other'
    if (value % 10 === 3 && tens !== 13) return 'few'
    return 'other'
}

function firstLocale(locales: string | readonly string[] | undefined): Locale {
    const tags = typeof locales === 'string' ? [locales] : (locales ?? [])
    for (const tag of tags) {
        const locale = matchLocale(tag)
        if (locale) return locale
    }
    return DEFAULT_LOCALE
}

class PackPluralRules {
    private readonly locale: Locale
    private readonly type: 'cardinal' | 'ordinal'

    constructor(locales?: string | readonly string[], options?: { type?: 'cardinal' | 'ordinal' }) {
        this.locale = firstLocale(locales)
        this.type = options?.type ?? 'cardinal'
    }

    static supportedLocalesOf(locales: string | readonly string[]): string[] {
        return (typeof locales === 'string' ? [locales] : [...locales]).filter(tag => matchLocale(tag) !== null)
    }

    select(value: number): PluralCategory {
        return this.type === 'ordinal' ? ordinal(this.locale, value) : cardinal(this.locale, value)
    }

    resolvedOptions() {
        const categories = this.type === 'ordinal' ? ORDINAL_CATEGORIES : CARDINAL_CATEGORIES
        return { locale: this.locale, type: this.type, pluralCategories: categories[this.locale] ?? (['one', 'other'] as PluralCategory[]), minimumIntegerDigits: 1, minimumFractionDigits: 0, maximumFractionDigits: 3 }
    }
}

export function installPluralRules(target: { PluralRules?: unknown } = Intl as { PluralRules?: unknown }): void {
    if (typeof target.PluralRules === 'function') return
    Object.defineProperty(target, 'PluralRules', { value: PackPluralRules, configurable: true, writable: true })
}

export { PackPluralRules }
