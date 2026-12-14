'use client'

import { useTranslations } from 'next-intl'

import { Field } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { setHolidayTheme, useHolidaySeason, useHolidayThemeChoice } from '@/lib/festive/holiday-theme'

// Only while the season lasts: out of it there is nothing to switch off.
export function HolidayThemeField() {
    const t = useTranslations('account.display')
    const season = useHolidaySeason()
    const on = useHolidayThemeChoice()
    if (!season) return null
    return (
        <Field orientation="row" label={t('holidayTheme')} helperText={t('holidayThemeHint')} htmlFor="holiday-theme">
            <Switch id="holiday-theme" checked={on} onCheckedChange={setHolidayTheme} />
        </Field>
    )
}
