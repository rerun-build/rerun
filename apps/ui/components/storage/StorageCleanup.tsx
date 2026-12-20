'use client'

import { largestStorageItems, type MachineStorage, type StorageItem, type StorageKind, type StoragePlace, type StorageTarget } from '@rerun/contracts'
import { PANEL_CARD, PanelList, PanelRow, PanelSection } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Segmented } from '@/components/ui/segmented'
import { cn } from '@/lib/utils'

import { ClearButton, Grew, ItemRow, KindGlyph, useFreeDisabledReason, useStorageFormat } from './StorageParts'

const FILTERS = ['all', 'coworker', 'shared', 'uploads', 'caches'] as const
type Filter = (typeof FILTERS)[number]

const inFilter = (filter: Filter, kind: StorageKind) => filter === 'all' || kind === filter

// Two coworkers can each hold `workspace/node_modules/`: a line is its place and its path.
const keyOf = (item: StorageItem, place: StoragePlace) => `${place.id}:${item.path}`

type FreeProps = { storage: MachineStorage; onFree: (target: StorageTarget) => void }

// What can go right now without losing any work: the caches and the logs, a row each.
export function FreeNow({ storage, onFree }: FreeProps) {
    const t = useTranslations('storage')
    const format = useStorageFormat()
    const freeable = storage.places.filter(place => place.clearable && place.bytes > 0).sort((a, b) => b.bytes - a.bytes)
    if (freeable.length === 0) return null
    return (
        <PanelSection label={t('cleanup.freeLossless', { size: format.bytes(freeable.reduce((sum, place) => sum + place.bytes, 0)) })} description={t('cleanup.freeLosslessHint')}>
            <PanelList>
                {freeable.map(place => (
                    <PanelRow
                        key={place.id}
                        leading={<KindGlyph kind={place.kind} />}
                        title={t(`kinds.${place.kind}`)}
                        description={t(`cleanup.why.${place.kind === 'logs' ? 'logs' : 'caches'}`)}
                        actions={
                            <span className="flex items-center gap-3">
                                <span className="flex flex-col items-end">
                                    <span className="text-sm tabular-nums">{format.bytes(place.bytes)}</span>
                                    <Grew bytes={place.grewBytes} className="max-sm:hidden" />
                                </span>
                                <ClearButton place={place} onFree={onFree} />
                            </span>
                        }
                    />
                ))}
            </PanelList>
        </PanelSection>
    )
}

// The largest files of the whole machine, filtered by place and picked several at a time. Last on its
// page: the bar of what is picked sticks to the bottom of the page.
export function LargestFiles({ storage, onFree }: FreeProps) {
    const t = useTranslations('storage')
    const format = useStorageFormat()
    const [filter, setFilter] = useState<Filter>('all')
    const disabledReason = useFreeDisabledReason()
    const [picked, setPicked] = useState<Set<string>>(new Set())
    const all = largestStorageItems(storage)
    // A cache is listed with its own Clear, never ticked: the selection only deletes.
    const items = all.filter(({ item, place }) => item.action !== null && inFilter(filter, place.kind))
    const pickedItems = all.filter(({ item, place }) => picked.has(keyOf(item, place)))
    const pickedBytes = pickedItems.reduce((sum, { item }) => sum + item.bytes, 0)
    const toggle = (key: string) =>
        setPicked(current => {
            const next = new Set(current)
            if (next.has(key)) next.delete(key)
            else next.add(key)
            return next
        })

    // Beside the title when there is room, under it on a phone, where the title would get squeezed.
    const filters = (className: string) => <Segmented variant="compact" options={FILTERS.map(value => ({ value, label: t(`cleanup.filters.${value}`) }))} value={filter} onChange={setFilter} className={className} />

    return (
        <>
            <PanelSection label={t('cleanup.largest')} aside={filters('hidden @lg:inline-flex')}>
                {filters('max-w-full overflow-x-auto @lg:hidden')}
                <div className={cn(PANEL_CARD, 'divide-y divide-border/60 overflow-hidden')}>
                    {items.length === 0 ? (
                        <p className="px-3 py-3 text-sm text-muted-foreground">{t('empty')}</p>
                    ) : (
                        items.map(({ item, place }) => {
                            const key = keyOf(item, place)
                            const pick = item.action === 'delete' ? <Checkbox size="sm" checked={picked.has(key)} onCheckedChange={() => toggle(key)} aria-label={item.path} /> : <span className="size-4 shrink-0" />
                            return <ItemRow key={key} item={item} place={place} showPlace onFree={onFree} leading={disabledReason ? undefined : pick} />
                        })
                    )}
                </div>
            </PanelSection>
            {pickedItems.length > 0 && (
                <div className="sticky bottom-0 -mx-4 -mb-8 flex flex-wrap items-center justify-between gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur">
                    <span className="text-sm">{t('cleanup.picked', { count: pickedItems.length, size: format.bytes(pickedBytes) })}</span>
                    <div className="flex gap-2">
                        <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>
                            {t('cleanup.unpick')}
                        </Button>
                        <Button size="sm" variant="destructive" onClick={() => onFree({ kind: 'items', items: pickedItems })}>
                            {t('cleanup.deletePicked')}
                        </Button>
                    </div>
                </div>
            )}
        </>
    )
}
