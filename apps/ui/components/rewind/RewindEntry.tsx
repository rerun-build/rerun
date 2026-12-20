'use client'

import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useEffect } from 'react'

import { useBrand } from '@/components/brand/BrandProvider'
import { CornerCard } from '@/components/layout/CornerCard'
import { MENU_ICON, MENU_ROW } from '@/components/layout/workspace-menu/menu-surface'
import { DropdownMenuIcon, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { clearSearchParams } from '@/lib/clear-search-params'
import { HistoryIcon } from '@/lib/icons'
import { rewindPalettesFor } from '@/lib/rewind/palettes'
import { useRewindStore } from '@/stores/rewind.store'

import { rewindInkStyle } from './palettes'
import dynamic from 'next/dynamic'

// The shader of the story (WebGL) loads with the card that shows it, never with the board.
const RewindStage = dynamic(() => import('./RewindStage').then(module => module.RewindStage), { ssr: false })

// A link that opens the story: `?rewind`, from the email or the mobile app.
const REWIND_PARAM = 'rewind'

// Reads the workspace's Rewind once the board has settled, opens it the first time, and on its link.
export function useRewindLauncher(workspaceId: number | undefined, ready: boolean) {
    const searchParams = useSearchParams()
    const asked = searchParams.has(REWIND_PARAM)

    useEffect(() => {
        if (!ready || !workspaceId) return
        let cancelled = false
        void useRewindStore
            .getState()
            .load(workspaceId)
            .then(year => {
                if (cancelled) return
                if (asked) clearSearchParams(REWIND_PARAM)
                const store = useRewindStore.getState()
                if (year && (asked || !store.alreadySeen())) store.openRewind()
            })
        return () => {
            cancelled = true
        }
    }, [ready, workspaceId, asked])
}

// Waits in the corner of the board until the story is watched or the card is closed.
export function RewindCornerCard({ className }: { className?: string }) {
    const t = useTranslations('rewind.corner')
    const year = useRewindStore(s => s.year)
    const shown = useRewindStore(s => s.cornerShown)
    const brand = useBrand()
    if (!year || !shown) return null
    const palette = rewindPalettesFor(brand).intro

    return (
        <CornerCard onOpen={() => useRewindStore.getState().openRewind()} onDismiss={() => useRewindStore.getState().dismissCorner()} dismissLabel={t('dismiss')} className={className}>
            <span className="relative isolate flex aspect-video items-end overflow-hidden border-b border-border p-3 text-(--rw-ink)" style={rewindInkStyle(palette)}>
                <RewindStage palette={palette} />
                <span className="relative text-4xl leading-none font-semibold tracking-tight">{year.year}</span>
            </span>
            <span className="block p-3 pe-10 text-sm font-medium text-balance text-foreground">{t('title', { year: year.year })}</span>
        </CornerCard>
    )
}

export function RewindMenuItem() {
    const t = useTranslations('rewind.corner')
    const year = useRewindStore(s => s.year)
    if (!year) return null
    return (
        <DropdownMenuItem onSelect={() => useRewindStore.getState().openRewind()} className={cn(MENU_ROW, 'whitespace-nowrap')}>
            <DropdownMenuIcon pose="rewind" className={MENU_ICON}>
                <HistoryIcon />
            </DropdownMenuIcon>
            {t('menu', { year: year.year })}
        </DropdownMenuItem>
    )
}
