'use client'

import { useTranslations } from 'next-intl'
import { useMemo } from 'react'

import { Combobox } from '@/components/ui/combobox'
import { currentZoneName, zoneOptions } from '@/lib/i18n/time-zone'

function timezones() {
    const supported = (Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf
    return zoneOptions(supported ? supported('timeZone') : [])
}

export function TimezoneCombobox({ value, onChange, placeholder, disabled }: { value: string; onChange: (tz: string) => void; placeholder?: string; disabled?: boolean }) {
    const t = useTranslations('agent.timezoneCombobox')
    const groups = useMemo(() => [{ id: 'zones', options: timezones().map(({ zone, formerNames }) => ({ value: zone, label: zone, keywords: formerNames })) }], [])

    return <Combobox groups={groups} value={value ? currentZoneName(value) : undefined} onChange={onChange} placeholder={placeholder || t('placeholder')} searchPlaceholder={t('search')} emptyText={t('empty')} disabled={disabled} />
}
