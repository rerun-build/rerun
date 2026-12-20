'use client'

import { PanelRow } from '@/components/ui/panel-row'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Languages } from '@/lib/icons'
import { localeNativeName, parseAcceptLanguage, PSEUDO_LOCALE, stableLocales, DEFAULT_LOCALE, type Locale } from '@rerun/i18n'
import { MOTION } from '@rerun/ui/motion'
import { PanelList, PanelSection } from '@rerun/ui/primitives'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

const AUTOMATIC = 'auto'
const SHOW_PSEUDO = process.env.NODE_ENV !== 'production'

export type LanguageChoice = Locale | typeof PSEUDO_LOCALE | null

export type LanguagePanelProps = {
    value: LanguageChoice
    onChange: (choice: LanguageChoice) => Promise<void>
}

function browserLocale(): Locale {
    if (typeof navigator === 'undefined') return DEFAULT_LOCALE
    return parseAcceptLanguage(navigator.languages.join(',')) ?? DEFAULT_LOCALE
}

export function LanguagePanel({ value, onChange }: LanguagePanelProps) {
    const t = useTranslations('account.language')
    const [pending, setPending] = useState<LanguageChoice | undefined>(undefined)
    const shown = pending === undefined ? value : pending
    const automatic = shown === null

    const pick = async (next: string) => {
        const choice = next === AUTOMATIC ? null : (next as LanguageChoice)
        setPending(choice)
        try {
            await onChange(choice)
        } finally {
            setPending(undefined)
        }
    }

    return (
        <PanelSection label={t('field')} description={t('coworkers')}>
            <PanelList>
                <PanelRow
                    icon={Languages}
                    title={t('appLanguage')}
                    description={
                        <motion.span key={String(automatic)} {...MOTION.fade} className="block">
                            {automatic ? t('automaticHint', { language: localeNativeName(browserLocale()) }) : t('chosen')}
                        </motion.span>
                    }
                    actions={
                        <Select value={shown ?? AUTOMATIC} onValueChange={pick} disabled={pending !== undefined}>
                            <SelectTrigger id="account-language" aria-label={t('appLanguage')} className="w-36 shrink-0 sm:w-44">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent position="popper" align="end">
                                <SelectItem value={AUTOMATIC}>{t('automatic')}</SelectItem>
                                {stableLocales().map(locale => (
                                    <SelectItem key={locale} value={locale} lang={locale}>
                                        {localeNativeName(locale)}
                                    </SelectItem>
                                ))}
                                {SHOW_PSEUDO && <SelectItem value={PSEUDO_LOCALE}>Pseudo ({PSEUDO_LOCALE})</SelectItem>}
                            </SelectContent>
                        </Select>
                    }
                />
            </PanelList>
        </PanelSection>
    )
}
