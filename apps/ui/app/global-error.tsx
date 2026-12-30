'use client'

import './globals.css'
import { CrashScreen } from '@/components/layout/CrashScreen'
import { DEFAULT_LOCALE, localeDirection, matchLocale, type Locale } from '@rerun/i18n'
import arabicCommon from '@rerun/i18n/messages/ar/common.json'
import bulgarianCommon from '@rerun/i18n/messages/bg/common.json'
import czechCommon from '@rerun/i18n/messages/cs/common.json'
import germanCommon from '@rerun/i18n/messages/de/common.json'
import englishCommon from '@rerun/i18n/messages/en/common.json'
import spanishCommon from '@rerun/i18n/messages/es/common.json'
import frenchCommon from '@rerun/i18n/messages/fr/common.json'
import hebrewCommon from '@rerun/i18n/messages/he/common.json'
import indonesianCommon from '@rerun/i18n/messages/id/common.json'
import italianCommon from '@rerun/i18n/messages/it/common.json'
import japaneseCommon from '@rerun/i18n/messages/ja/common.json'
import koreanCommon from '@rerun/i18n/messages/ko/common.json'
import macedonianCommon from '@rerun/i18n/messages/mk/common.json'
import malayCommon from '@rerun/i18n/messages/ms/common.json'
import dutchCommon from '@rerun/i18n/messages/nl/common.json'
import polishCommon from '@rerun/i18n/messages/pl/common.json'
import portugueseCommon from '@rerun/i18n/messages/pt/common.json'
import romanianCommon from '@rerun/i18n/messages/ro/common.json'
import russianCommon from '@rerun/i18n/messages/ru/common.json'
import serbianCommon from '@rerun/i18n/messages/sr/common.json'
import turkishCommon from '@rerun/i18n/messages/tr/common.json'
import ukrainianCommon from '@rerun/i18n/messages/uk/common.json'
import vietnameseCommon from '@rerun/i18n/messages/vi/common.json'
import chineseCommon from '@rerun/i18n/messages/zh/common.json'
import taiwaneseCommon from '@rerun/i18n/messages/zh-TW/common.json'
import { NextIntlClientProvider } from 'next-intl'

// This replaces the root layout and its intl provider, so the crash screen brings its own small pack,
// in the language the page was showing (the `lang` the root layout wrote on <html>).
const COMMON_PACKS: Record<Locale, Partial<typeof englishCommon>> = { en: englishCommon, fr: frenchCommon, es: spanishCommon, pt: portugueseCommon, de: germanCommon, tr: turkishCommon, ar: arabicCommon, zh: chineseCommon, 'zh-TW': taiwaneseCommon, he: hebrewCommon, ko: koreanCommon, ro: romanianCommon, uk: ukrainianCommon, nl: dutchCommon, vi: vietnameseCommon, ja: japaneseCommon, it: italianCommon, ru: russianCommon, bg: bulgarianCommon, sr: serbianCommon, mk: macedonianCommon, cs: czechCommon, pl: polishCommon, id: indonesianCommon, ms: malayCommon }

export default function GlobalError() {
    // This replaces the root layout, so the theme class next-themes put on <html> would be dropped.
    const htmlClassName = typeof document === 'undefined' ? 'h-full antialiased' : document.documentElement.className
    const locale = (typeof document === 'undefined' ? null : matchLocale(document.documentElement.lang)) ?? DEFAULT_LOCALE

    return (
        <html lang={locale} dir={localeDirection(locale)} className={htmlClassName} suppressHydrationWarning>
            <body className="min-h-full flex flex-col font-sans">
                <NextIntlClientProvider locale={locale} messages={{ common: { ...englishCommon, ...COMMON_PACKS[locale] } }}>
                    <CrashScreen />
                </NextIntlClientProvider>
            </body>
        </html>
    )
}
