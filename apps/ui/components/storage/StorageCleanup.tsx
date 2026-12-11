'use client'

import { largestStorageItems, type MachineStorage, type StorageItem, type StorageKind, type StoragePlace, type StorageTarget } from '@rerun/contracts'
import { PANEL_CARD } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Segmented } from '@/components/ui/segmented'
import { cn } from '@/lib/utils'

import { ClearButton, Grew, ItemRow, KindGlyph, StorageSectionTitle, useFreeDisabledReason, useStorageFormat } from './StorageParts'

const FILTERS = ['all', 'coworker', 'shared', 'uploads', 'caches'] as const
type Filter = (typeof FILTERS)[number]

const inFilter = (filter: Filter, kind: StorageKind) => filter === 'all' || kind === filter

// Two coworkers can each hold `workspace/node_modules/`: a line is its place and its path.
const keyOf = (item: StorageItem, place: StoragePlace) => `${place.id}:${item.path}`

type FreeProps = { storage: MachineStorage; onFree: (target: StorageTarget) => void }

// What can go right now without losing any work: the caches and the logs.
export function FreeNow({ storage, onFree }: FreeProps) {
    const t = useTranslations('storage')
    const format = useStorageFormat()
    const freeable = storage.places.filter(place => place.clearable && place.bytes > 0).sort((a, b) => b.bytes - a.bytes)
    if (freeable.length === 0) return null
    return (
        <section>
            <StorageSectionTitle>{t('cleanup.freeNow', { size: format.bytes(freeable.reduce((sum, place) => sum + place.bytes, 0)) })}</StorageSectionTitle>
            <div className="grid grid-cols-1 gap-2 @md:grid-cols-2 @2xl:grid-cols-3">
                {freeable.map(place => (
                    <Suggestion key={place.id} place={place} onFree={onFree} />
                ))}
            </div>
        </section>
    )
}

function Suggestion({ place, onFree }: { place: StoragePlace; onFree: (target: StorageTarget) => void }) {
    const t = useTranslations('storage')
    const format = useStorageFormat()
    return (
        <div className={cn(PANEL_CARD, 'flex min-w-0 flex-col gap-3 p-3')}>
            <div className="flex min-w-0 items-start gap-2.5">
                <KindGlyph kind={place.kind} />
                <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{t(`kinds.${place.kind}`)}</p>
                    <p className="line-clamp-2 text-xs text-muted-foreground">{t(`cleanup.why.${place.kind === 'logs' ? 'logs' : 'caches'}`)}</p>
                </div>
            </div>
            <div className="mt-auto flex items-center justify-between gap-2">
                <span className="flex flex-col">
                    <span className="text-sm font-medium tabular-nums">{format.bytes(place.bytes)}</span>
                    <Grew bytes={place.grewBytes} />
                </span>
                <ClearButton place={place} onFree={onFree} />
            </div>
        </div>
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

    return (
        <>
            <section>
                <StorageSectionTitle actions={<Segmented variant="compact" options={FILTERS.map(value => ({ value, label: t(`cleanup.filters.${value}`) }))} value={filter} onChange={setFilter} className="max-w-full overflow-x-auto" />}>{t('cleanup.largest')}</StorageSectionTitle>
                <div className={cn(PANEL_CARD, 'divide-y overflow-hidden')}>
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
            </section>
            {pickedItems.length > 0 && (
                <div className="sticky bottom-0 -mx-4 -mb-4 flex flex-wrap items-center justify-between gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur">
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
