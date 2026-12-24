'use client'

import { formatDate } from '@rerun/i18n/format'
import { Orb } from '@rerun/ui/foreman'
import { Appear } from '@rerun/ui/motion'
import { useLocale, useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { DeepBand } from '@/components/ui/shader-band'
import { Play } from '@/lib/icons'
import { rewindClosesOn } from '@/lib/rewind/period'
import { useRewindStore } from '@/stores/rewind.store'

// The Rewind as a passing banner at the top of the profile, while it can be watched: the deep
// band of the app, the year faint behind it, the Chief of Staff popping its head in. On a narrow page the
// button goes under the line, on the right, and the Chief of Staff to the bottom-left corner.
export function RewindBanner() {
    const t = useTranslations('rewind.banner')
    const locale = useLocale()
    const year = useRewindStore(s => s.year)
    if (!year) return null
    const until = formatDate(`${rewindClosesOn(year.year)}T12:00:00Z`, locale, { day: 'numeric', month: 'short' })

    return (
        <DeepBand className="@container">
            <span aria-hidden className="pointer-events-none absolute end-6 -bottom-[0.22em] text-[7rem] leading-none font-black tracking-[-0.07em] text-white/8 select-none @lg:end-40 @lg:text-[10rem]">
                {year.year}
            </span>
            <Appear preset="lift" delay={0.25} className="pointer-events-none absolute -start-2 -bottom-8 origin-bottom-left scale-[0.7] @lg:hidden">
                <span className="block drop-shadow-lg">
                    <Orb size={100} state="speaking" facing="right" />
                </span>
            </Appear>
            <Appear preset="lift" delay={0.25} className="pointer-events-none absolute end-14 -bottom-8 hidden @lg:block">
                <span className="block drop-shadow-lg">
                    <Orb size={100} state="speaking" facing="left" />
                </span>
            </Appear>
            <div className="relative flex min-h-28 flex-wrap items-center justify-end gap-x-6 gap-y-4 px-5 py-5 @lg:justify-start @lg:pe-48">
                <div className="min-w-[min(100%,11rem)] basis-full @lg:basis-0 @lg:flex-1">
                    <span className="inline-flex rounded-full bg-white/15 px-2.5 py-1 text-[11px] leading-none font-semibold ring-1 ring-white/25">{t('until', { year: year.year, date: until })}</span>
                    <p className="mt-2 text-2xl leading-[1.05] font-bold tracking-tight text-balance @lg:text-[1.75rem]">{t('title')}</p>
                </div>
                <Button variant="band" onClick={() => useRewindStore.getState().openRewind()}>
                    <Play className="size-4 fill-current" />
                    {t('watch')}
                </Button>
            </div>
        </DeepBand>
    )
}
