'use client'

import { useTranslations } from 'next-intl'

import { PanelToggle } from '@/components/ui/panel-row'
import { PartyPopper } from '@/lib/icons'
import { setHolidayTheme, useHolidaySeason, useHolidayThemeChoice } from '@/lib/festive/holiday-theme'

// Only while the season lasts: out of it there is nothing to switch off.
export function HolidayThemeField() {
    const t = useTranslations('account.display')
    const season = useHolidaySeason()
    const on = useHolidayThemeChoice()
    if (!season) return null
    return <PanelToggle icon={PartyPopper} title={t('holidayTheme')} description={t('holidayThemeHint')} checked={on} onCheckedChange={setHolidayTheme} />
}
