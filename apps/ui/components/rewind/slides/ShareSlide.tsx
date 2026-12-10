'use client'

import { useTranslations } from 'next-intl'

import { CopyIcon, DownloadIcon, Share2Icon } from '@/lib/icons'

import type { RewindPalette } from '../palettes'
import { RewindShareCard } from '../RewindShareCard'
import type { RewindSystem } from '../RewindStage'
import type { RewindYear } from '../types'
import { Kicker, Rise, SlideBody } from './parts'

export function ShareSlide({ year, system, palette }: { year: RewindYear; system: RewindSystem; palette: RewindPalette }) {
    const t = useTranslations('rewind.share')
    const actions = [
        { key: 'download', icon: DownloadIcon, label: t('download') },
        { key: 'copy', icon: CopyIcon, label: t('copyLink') },
        { key: 'share', icon: Share2Icon, label: t('share') },
    ]

    return (
        <SlideBody className="items-center justify-between gap-[4cqw] pt-[14cqw]">
            <Kicker>{t('kicker')}</Kicker>
            <Rise delay={0.2} className="flex min-h-0 w-full flex-1 items-center justify-center [container-type:size]">
                <RewindShareCard
                    year={year}
                    system={system}
                    palette={palette}
                    format="story"
                    className="rounded-[4cqw] shadow-2xl ring-1 ring-(--rw-ink)/15"
                    style={{ width: 'min(100cqw, calc(100cqh * 9 / 16))' }}
                />
            </Rise>
            <Rise delay={0.5} className="flex w-full flex-wrap justify-center gap-[2.4cqw]">
                {actions.map(({ key, icon: Icon, label }) => (
                    <button
                        key={key}
                        type="button"
                        data-rewind-control
                        className="inline-flex min-h-11 items-center gap-[2cqw] rounded-full bg-(--rw-ink) px-[5cqw] py-[2.6cqw] text-[3.8cqw] font-semibold text-(--rw-plate) transition-opacity hover:opacity-90"
                    >
                        <Icon className="size-[4.4cqw]" />
                        {label}
                    </button>
                ))}
            </Rise>
        </SlideBody>
    )
}
