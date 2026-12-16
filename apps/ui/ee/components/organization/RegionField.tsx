'use client'

import type { Continent, RegionPlace, WorkspaceRegion } from '@rerun/cloud/engines'
import { CountryFlag } from '@rerun/cloud/flags'
import { formatDate } from '@rerun/i18n/format'
import { BorderBeam } from '@rerun/ui'
import { useLocale, useTranslations } from 'next-intl'

import { Field } from '@/components/ui/field'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useNow } from '@/hooks/useNow'
import { cn } from '@/lib/utils'

// The browser's time zone says which side of the Atlantic the agency works from. None on the server.
export function closestRegion(regions: WorkspaceRegion[], timeZone: string | null): string | null {
    const near: Continent | null = timeZone?.startsWith('America/') ? 'northAmerica' : timeZone?.startsWith('Europe/') ? 'europe' : null
    const open = regions.filter(region => region.available)
    return (open.find(region => region.continent === near) ?? open[0])?.id ?? null
}

function useCountryName(): (country: string) => string {
    const locale = useLocale()
    const names = new Intl.DisplayNames([locale, 'en'], { type: 'region' })
    return country => names.of(country) ?? country
}

// Where a workspace's machine runs, as one line: its flag and its country.
export function RegionLabel({ region }: { region: RegionPlace }) {
    const countryName = useCountryName()
    return (
        <span className="inline-flex items-center gap-1.5">
            <CountryFlag country={region.country} className="h-3 w-4 shrink-0 rounded-[2px]" />
            {countryName(region.country)}
        </span>
    )
}

type RegionFieldProps = { regions: WorkspaceRegion[]; value: string | null; onChange: (id: string) => void }

export function RegionField({ regions, value, onChange }: RegionFieldProps) {
    const t = useTranslations('organization.create')
    const locale = useLocale()
    const now = useNow(30_000)
    const countryName = useCountryName()
    return (
        <Field label={t('region')}>
            <div role="radiogroup" aria-label={t('region')} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {regions.map(region => {
                    const selected = region.id === value
                    return (
                        <TooltipDisabledReason key={region.id} reason={region.available ? undefined : t('regionFull')} className="flex">
                            <button
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                disabled={!region.available}
                                onClick={() => onChange(region.id)}
                                className={cn(
                                    'relative flex w-full items-center gap-3 rounded-xl p-3 text-start ring-1 ring-border transition-colors disabled:opacity-45 [&:disabled_svg]:grayscale',
                                    !selected && 'enabled:hover:bg-accent/40 enabled:hover:ring-muted-foreground/40',
                                )}
                            >
                                {selected && <BorderBeam animated pattern="arcs" tone="brand" glow width={1} duration={7} />}
                                <CountryFlag country={region.country} className="h-6 w-8 shrink-0 rounded-[3px]" />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-medium">{countryName(region.country)}</span>
                                    <span className="block truncate text-xs text-muted-foreground">{region.city}</span>
                                </span>
                                <span suppressHydrationWarning className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                    {formatDate(now, locale, { hour: 'numeric', minute: '2-digit', timeZone: region.timeZone })}
                                </span>
                            </button>
                        </TooltipDisabledReason>
                    )
                })}
            </div>
        </Field>
    )
}
