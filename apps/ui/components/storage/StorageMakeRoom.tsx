'use client'

import type { MachineStorage, StorageTarget } from '@rerun/contracts'
import { PanelList, PanelRow, PanelSection } from '@rerun/ui/primitives'
import { AnimatedSize } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { useNow } from '@/hooks/useNow'
import { ChevronDownIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { makeRoomSuggestions, type MakeRoomSuggestion } from './make-room'
import { ItemRow, KindGlyph, PlaceFace, usePlaceName, useStorageFormat } from './StorageParts'

// What frees room once someone has looked: each suggestion opens on its files, every one deleted
// through the page's confirmation.
export function MakeRoom({ storage, onFree }: { storage: MachineStorage; onFree: (target: StorageTarget) => void }) {
    const t = useTranslations('storage.makeRoom')
    const now = useNow(null)
    const [open, setOpen] = useState<string | null>(null)
    const suggestions = makeRoomSuggestions(storage, now)
    if (suggestions.length === 0) return null
    return (
        <PanelSection label={t('title')} description={t('hint')}>
            <PanelList>
                {suggestions.map(suggestion => {
                    const id = suggestion.kind === 'grew' ? suggestion.place.id : 'forgotten'
                    const expanded = open === id
                    return (
                        <div key={id}>
                            <SuggestionRow suggestion={suggestion} expanded={expanded} onToggle={() => setOpen(expanded ? null : id)} />
                            <AnimatedSize>
                                {expanded && (
                                    <div className="ms-14 me-2 mb-2 overflow-hidden rounded-lg bg-background">
                                        {suggestion.items.map(({ item, place }) => (
                                            <ItemRow key={`${place.id}:${item.path}`} item={item} place={place} showPlace={suggestion.kind === 'forgotten'} onFree={onFree} />
                                        ))}
                                    </div>
                                )}
                            </AnimatedSize>
                        </div>
                    )
                })}
            </PanelList>
        </PanelSection>
    )
}

function SuggestionRow({ suggestion, expanded, onToggle }: { suggestion: MakeRoomSuggestion; expanded: boolean; onToggle: () => void }) {
    const t = useTranslations('storage.makeRoom')
    const format = useStorageFormat()
    const placeName = usePlaceName()
    const action = (
        <span className="flex items-center gap-3">
            <span className="text-sm tabular-nums">{format.bytes(suggestion.bytes)}</span>
            <Button type="button" size="sm" variant="outline" aria-expanded={expanded} onClick={onToggle}>
                {t('see')}
                <ChevronDownIcon className={cn('transition-transform duration-(--motion-fast) ease-standard', expanded && 'rotate-180')} />
            </Button>
        </span>
    )
    if (suggestion.kind === 'forgotten') return <PanelRow leading={<KindGlyph kind="uploads" />} title={t('forgotten')} description={t('forgottenHint', { count: suggestion.items.length })} actions={action} />
    return <PanelRow leading={<PlaceFace place={suggestion.place} />} title={placeName(suggestion.place)} description={t('grew', { size: format.bytes(suggestion.place.grewBytes), count: suggestion.items.length })} actions={action} />
}
