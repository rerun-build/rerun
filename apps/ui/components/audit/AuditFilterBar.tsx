'use client'

import { AUDIT_CATEGORIES, type AuditEvent, auditCategoryOf } from '@rerun/contracts'
import { useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { FilterSelect, type FilterOption } from '@/components/ui/filter-select'
import { Chip, PeriodPicker, periodOf } from '@/components/usage/UsageFilters'
import { useUsageFormat } from '@/components/usage/usage-directory'
import { DAY, type Period, type PeriodPreset } from '@/components/usage/usage-model'
import { DownloadIcon } from '@/lib/icons'

import { AuditActorAvatar, CATEGORY_ICONS, actorKeyOf, distinctActors, useAuditText } from './audit-shared'

const DIMENSIONS = ['who', 'type', 'box'] as const
type Dimension = (typeof DIMENSIONS)[number]
type Values = Record<Dimension, string[]>

const NO_BOX = 'none'
const HISTORY_DAYS = 365

export function useAuditFilters(events: AuditEvent[], now: number, initial: PeriodPreset = '30d') {
    const [range, setRange] = useState<{ preset: PeriodPreset | null; custom: Period | null }>({ preset: initial, custom: null })
    const [values, setValues] = useState<Values>({ who: [], type: [], box: [] })
    const period = useMemo(() => periodOf(range, now), [range, now])

    const inPeriod = useMemo(() => events.filter(event => isWithin(event, period)), [events, period])
    const filtered = useMemo(() => inPeriod.filter(event => matches(event, values)), [inPeriod, values])

    return {
        period,
        values,
        inPeriod,
        filtered,
        setPeriod: (next: Period) => setRange({ preset: next.preset, custom: next.preset ? null : next }),
        setValues: (dimension: Dimension, next: string[]) => setValues(prev => ({ ...prev, [dimension]: next })),
        toggle: (dimension: Dimension, value: string) => setValues(prev => ({ ...prev, [dimension]: prev[dimension].includes(value) ? prev[dimension].filter(v => v !== value) : [...prev[dimension], value] })),
        clear: () => setValues({ who: [], type: [], box: [] }),
        activeCount: values.who.length + values.type.length + values.box.length,
    }
}

export type AuditFiltersApi = ReturnType<typeof useAuditFilters>

const isWithin = (event: AuditEvent, period: Period) => {
    const at = new Date(event.at).getTime()
    return at >= period.from && at <= period.to
}

function matches(event: AuditEvent, values: Values) {
    if (values.who.length && !values.who.includes(actorKeyOf(event.actor))) return false
    if (values.type.length && !values.type.includes(auditCategoryOf(event))) return false
    if (values.box.length && !values.box.includes(event.box ?? NO_BOX)) return false
    return true
}

// The bar of the Usage dialog, on the events of the log: the period, one menu per dimension, the
// export, then the filters in effect as chips.
export function AuditFilterBar({ api, events, now, onExport }: { api: AuditFiltersApi; events: AuditEvent[]; now: number; onExport: () => void }) {
    const { t, actorName } = useAuditText()
    const format = useUsageFormat()

    const options = useMemo((): Record<Dimension, FilterOption[]> => {
        const boxes = [...new Set(events.map(event => event.box ?? NO_BOX))]
        return {
            who: distinctActors(events).map(({ key, actor }) => ({ value: key, label: actorName(actor), icon: <AuditActorAvatar actor={actor} size={20} /> })),
            type: AUDIT_CATEGORIES.map(category => {
                const CategoryIcon = CATEGORY_ICONS[category]
                return { value: category, label: t(`categories.${category}`), icon: <CategoryIcon className="size-3.5 text-muted-foreground" /> }
            }),
            box: boxes.map(box => ({ value: box, label: box === NO_BOX ? t('filters.noBox') : box })),
        }
    }, [events, actorName, t])

    return (
        <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
                <PeriodPicker period={api.period} now={now} earliest={now - HISTORY_DAYS * DAY} format={format} onChange={api.setPeriod} />
                {DIMENSIONS.map(dimension => (
                    <FilterSelect key={dimension} label={t(`filters.${dimension}`)} options={options[dimension]} values={api.values[dimension]} onChange={next => api.setValues(dimension, next)} />
                ))}
                <Button variant="outline" size="sm" className="ms-auto h-9" onClick={onExport} disabled={!api.filtered.length}>
                    <DownloadIcon className="size-3.5" />
                    {t('filters.export')}
                </Button>
            </div>
            {api.activeCount > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                    {DIMENSIONS.flatMap(dimension =>
                        api.values[dimension].map(value => {
                            const option = options[dimension].find(o => o.value === value)
                            return (
                                <Chip key={`${dimension}-${value}`} onRemove={() => api.toggle(dimension, value)} removeLabel={t('filters.remove')}>
                                    {option?.icon ?? <span className="ps-1.5" />}
                                    <span className="max-w-32 truncate">{option?.label ?? value}</span>
                                </Chip>
                            )
                        })
                    )}
                    <Button variant="ghost" size="sm" onClick={api.clear}>
                        {t('filters.clearAll')}
                    </Button>
                    <span className="ms-auto text-xs text-muted-foreground tabular-nums">{t('filters.shown', { shown: api.filtered.length, total: api.inPeriod.length })}</span>
                </div>
            )}
        </div>
    )
}
