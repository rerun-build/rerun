'use client'

import { CountryFlag } from '@rerun/cloud/flags'
import type { RegionPlace } from '@rerun/cloud/engines'
import { formatDate } from '@rerun/i18n/format'
import { PanelList, PanelRow, PanelSection } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'

import { useNow } from '@/hooks/useNow'
import { countryName } from '@/lib/country-name'

const CLOCK_MS = 30_000

// Where the workspace's machine stands, its files, its Brain and its shared database with it: the
// country, the city and the time there.
export function MachinePlace({ place }: { place: RegionPlace }) {
    const t = useTranslations('workspace.aiData.machine')
    const locale = useLocale()
    const now = useNow(CLOCK_MS)
    return (
        <PanelSection label={t('title')} description={t('hint')}>
            <PanelList>
                <PanelRow leading={<CountryFlag country={place.country} className="h-6 w-8 shrink-0 rounded-[3px]" />} title={countryName(place.country, locale)} description={t('where', { city: place.city, time: formatDate(now, locale, { hour: '2-digit', minute: '2-digit', timeZone: place.timeZone }) })} />
            </PanelList>
        </PanelSection>
    )
}
