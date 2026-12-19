'use client'

import { useTranslations } from 'next-intl'

import { BrandLogo } from '@/components/brand/BrandLogo'
import { useBrand } from '@/components/brand/BrandProvider'
import type { CoworkerShareStats } from '@/lib/coworker-share/stats'

import { CoworkerShareCard } from './CoworkerShareCard'
import { INK, colorOf, tint } from './parts'

// The link preview of a coworker's page (1200 x 630): its portrait card on the pastel of its colour,
// who it is beside it.
export function CoworkerSharePreview({ stats }: { stats: CoworkerShareStats }) {
    const t = useTranslations('coworkerShare.page')
    const brand = useBrand()
    const color = colorOf(stats)
    return (
        <div className="flex size-full items-center gap-14 px-16" style={{ background: tint(color, 14), color: tint(color, 72, INK) }}>
            <CoworkerShareCard card="portrait" stats={stats} format="square" className="w-[480px] shrink-0 rounded-[36px] shadow-[0_24px_60px_rgb(0_0_0/0.14)]" />
            <div className="flex min-w-0 flex-col gap-5">
                <p className="text-[26px] font-semibold opacity-75">{t('kicker', { owner: stats.owner })}</p>
                <p className="text-[64px] leading-[1.02] font-bold tracking-[-0.03em] text-balance">{t('title', { name: stats.name })}</p>
                <span className="mt-4 flex items-center gap-3 text-[26px] font-semibold" style={{ color: INK }}>
                    <BrandLogo compact style={{ width: 40, height: 40 }} />
                    {brand.name}
                </span>
            </div>
        </div>
    )
}
