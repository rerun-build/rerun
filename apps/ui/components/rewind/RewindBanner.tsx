'use client'

import { formatDate } from '@rerun/i18n/format'
import { Orb } from '@rerun/ui/foreman'
import { Appear } from '@rerun/ui/motion'
import { useLocale, useTranslations } from 'next-intl'
import dynamic from 'next/dynamic'
import type { CSSProperties } from 'react'

import { useBrand } from '@/components/brand/BrandProvider'
import { Button } from '@/components/ui/button'
import { Play } from '@/lib/icons'
import { rewindPalettesFor } from '@/lib/rewind/palettes'
import { rewindClosesOn } from '@/lib/rewind/period'
import { useRewindStore } from '@/stores/rewind.store'

import { rewindInkStyle } from './palettes'

const RewindStage = dynamic(() => import('./RewindStage').then(module => module.RewindStage), { ssr: false })

const ORB_SHADOW = { filter: 'drop-shadow(0 14px 22px rgb(0 0 0 / 0.4))' }

// The Rewind as a passing banner at the top of the profile, while it can be watched: the story's own
// stage, the year written huge behind it, the Chief of Staff popping its head in. On a narrow page the
// button goes under the line, on the right, and the Chief of Staff to the bottom-left corner.
export function RewindBanner() {
    const t = useTranslations('rewind.banner')
    const locale = useLocale()
    const year = useRewindStore(s => s.year)
    const palette = rewindPalettesFor(useBrand()).persona
    if (!year) return null
    const until = formatDate(`${rewindClosesOn(year.year)}T12:00:00Z`, locale, { day: 'numeric', month: 'short' })

    return (
        <div
            className="@container relative isolate overflow-hidden rounded-2xl text-(--rw-ink) ring-1 ring-white/15 ring-inset"
            style={{ ...rewindInkStyle(palette), '--rw-ink': '#fff', '--rw-plate': '#111', boxShadow: `0 26px 50px -26px ${palette.front}, 0 10px 20px -12px rgb(0 0 0 / 0.35)` } as CSSProperties}
        >
            <RewindStage palette={palette} />
            <span aria-hidden className="pointer-events-none absolute end-6 -bottom-[0.22em] text-[7rem] leading-none font-black tracking-[-0.07em] opacity-30 mix-blend-overlay select-none @lg:end-40 @lg:text-[10rem]">
                {year.year}
            </span>
            <Appear preset="lift" delay={0.25} className="pointer-events-none absolute -start-2 -bottom-8 origin-bottom-left scale-[0.7] @lg:hidden">
                <span className="block" style={ORB_SHADOW}>
                    <Orb size={100} state="speaking" facing="right" />
                </span>
            </Appear>
            <Appear preset="lift" delay={0.25} className="pointer-events-none absolute end-14 -bottom-8 hidden @lg:block">
                <span className="block" style={ORB_SHADOW}>
                    <Orb size={100} state="speaking" facing="left" />
                </span>
            </Appear>
            <div className="relative flex min-h-28 flex-wrap items-center justify-end gap-x-6 gap-y-4 px-5 py-5 @lg:justify-start @lg:pe-48">
                <div className="min-w-[min(100%,11rem)] basis-full @lg:basis-0 @lg:flex-1">
                    <span className="inline-flex rounded-full bg-black/20 px-2.5 py-1 text-[11px] leading-none font-semibold ring-1 ring-white/25 backdrop-blur-md">{t('until', { year: year.year, date: until })}</span>
                    <p className="mt-2 text-2xl leading-[1.05] font-bold tracking-tight text-balance [text-shadow:0_2px_14px_rgb(0_0_0/0.35)] @lg:text-[1.75rem]">{t('title')}</p>
                </div>
                <Button onClick={() => useRewindStore.getState().openRewind()} className="h-10 shrink-0 rounded-full bg-(--rw-ink) px-5 text-(--rw-plate) shadow-[0_10px_24px_-8px_rgb(0_0_0/0.5)] hover:opacity-90">
                    <Play className="size-4 fill-current" />
                    {t('watch')}
                </Button>
            </div>
        </div>
    )
}
