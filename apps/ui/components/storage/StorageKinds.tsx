'use client'

import { storageKindTotals, type MachineStorage, type StorageKindTotal, type StoragePlace, type StorageTarget } from '@rerun/contracts'
import { PANEL_CARD, PanelSection } from '@rerun/ui/primitives'
import { AnimatedSize } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { ChevronRightIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { AskChiefButton, ClearButton, Grew, ItemRow, KindDot, KindGlyph, PlaceFace, usePlaceName, useStorageFormat } from './StorageParts'

// The kinds by size, each opening in place on what fills it: the coworkers, then their files.
export function KindList({ storage, onFree, onAskChief }: { storage: MachineStorage; onFree: (target: StorageTarget) => void; onAskChief?: () => void }) {
    const t = useTranslations('storage')
    const totals = storageKindTotals(storage)
    const [open, setOpen] = useState<string | null>(null)
    return (
        <PanelSection label={t('overview.title')}>
            <div className={cn(PANEL_CARD, 'overflow-hidden')}>
                {totals.map(total => (
                    <KindRow key={total.kind} total={total} storage={storage} open={open === total.kind} onToggle={() => setOpen(open === total.kind ? null : total.kind)} onFree={onFree} onAskChief={onAskChief} />
                ))}
            </div>
        </PanelSection>
    )
}

function KindRow({ total, storage, open, onToggle, onFree, onAskChief }: { total: StorageKindTotal; storage: MachineStorage; open: boolean; onToggle: () => void; onFree: (target: StorageTarget) => void; onAskChief?: () => void }) {
    const t = useTranslations('storage')
    const format = useStorageFormat()
    const system = total.kind === 'system'
    const home = total.kind === 'home'
    // The hub keeps the folders of the home from a member who does not reach every Box.
    const locked = system || (home && total.places.every(place => place.largest.length === 0))
    const hint = () => {
        if (total.kind === 'coworker') return t('coworkerCount', { count: total.places.length })
        const rerun = total.places[0]?.rerunBytes
        return rerun ? t('home.split', { os: format.bytes(total.bytes - rerun), rerun: format.bytes(rerun) }) : t(`hints.${total.kind}`)
    }
    const single = total.places.length === 1 ? total.places[0] : null
    return (
        <div className="relative not-first:before:absolute not-first:before:end-0 not-first:before:start-15 not-first:before:top-0 not-first:before:border-t not-first:before:border-border/60">
            <button type="button" disabled={locked} onClick={onToggle} aria-expanded={open} className="flex w-full min-w-0 items-center gap-3 bg-linear-to-r from-transparent to-transparent px-4 py-3 text-start transition-colors duration-(--motion-fast) ease-standard hover:from-accent/70 disabled:hover:from-transparent">
                <KindGlyph kind={total.kind} />
                <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-sm font-medium">
                        <KindDot kind={total.kind} />
                        <span className="min-w-0 text-pretty">{t(`kinds.${total.kind}`)}</span>
                    </span>
                    <span className={cn('text-xs text-muted-foreground', 'block', system || home ? 'text-pretty' : 'truncate')}>{hint()}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end">
                    <span className="text-sm tabular-nums">{format.bytes(total.bytes)}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{format.percent(total.bytes / storage.diskBytes)}</span>
                </span>
                {locked ? <span className="size-4 shrink-0" /> : <ChevronRightIcon className={cn('size-4 shrink-0 text-muted-foreground transition-transform rtl:rotate-180', open && 'rotate-90 rtl:rotate-90')} />}
            </button>
            <AnimatedSize>
                {open && !locked && (
                    <div className="border-t border-border/60 bg-background/40">
                        {total.places.map(place => (total.kind === 'coworker' ? <CoworkerLine key={place.id} place={place} onFree={onFree} /> : <PlaceItems key={place.id} place={place} onFree={onFree} />))}
                        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                            <Grew bytes={total.grewBytes} />
                            {single && <ClearButton place={single} onFree={onFree} size="xs" />}
                            {home && onAskChief && <AskChiefButton onAsk={onAskChief} />}
                        </div>
                    </div>
                )}
            </AnimatedSize>
        </div>
    )
}

// A coworker in one line: its face, what its parts weigh, how much it grew. It opens on its largest files.
function CoworkerLine({ place, onFree }: { place: StoragePlace; onFree: (target: StorageTarget) => void }) {
    const t = useTranslations('storage.parts')
    const format = useStorageFormat()
    const placeName = usePlaceName()
    const [open, setOpen] = useState(false)
    const parts = (place.parts ?? []).filter(part => part.bytes > 0).sort((a, b) => b.bytes - a.bytes)
    return (
        <div>
            <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full min-w-0 items-center gap-2.5 bg-linear-to-r from-transparent to-transparent px-4 py-2 text-start transition-colors duration-(--motion-fast) ease-standard hover:from-accent/70">
                <PlaceFace place={place} size="xs" />
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{placeName(place)}</span>
                    <span className="block truncate text-xs text-muted-foreground">{parts.map(part => `${t(part.part)} ${format.bytes(part.bytes)}`).join(' · ')}</span>
                </span>
                <Grew bytes={place.grewBytes} className="max-sm:hidden" />
                <span className="shrink-0 text-sm tabular-nums">{format.bytes(place.bytes)}</span>
                <ChevronRightIcon className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform rtl:rotate-180', open && 'rotate-90 rtl:rotate-90')} />
            </button>
            {open && (
                <div className="ms-6 border-s">
                    <PlaceItems place={place} onFree={onFree} />
                </div>
            )}
        </div>
    )
}

function PlaceItems({ place, onFree }: { place: StoragePlace; onFree: (target: StorageTarget) => void }) {
    const t = useTranslations('storage')
    if (place.largest.length === 0) return <p className="px-3 py-2 text-xs text-muted-foreground">{t('empty')}</p>
    return (
        <div className="divide-y divide-border/60">
            {place.largest.map(item => (
                <ItemRow key={item.path} item={item} place={place} onFree={onFree} />
            ))}
        </div>
    )
}
