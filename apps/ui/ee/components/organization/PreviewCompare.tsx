'use client'

import type { Brand, OrganizationTheme } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'

import type { PreviewSurface, PreviewTheme } from '@/ee/lib/organizations/console-routes'
import { GripVerticalIcon, MoonIcon, SunIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { addressOf } from './BrandScreenPreview'
import { Browser } from './Browser'
import { PreviewFrame } from './PreviewFrame'

const PREVIEW_WIDTH = 1180

const SPLIT_STEP = 5
const LABEL_HIDDEN_UNDER = 18

type PreviewCompareProps = { surface: PreviewSurface; brand: Brand; draftTheme?: OrganizationTheme; coworkerImageUrls?: string[]; path?: (surface: PreviewSurface, theme: PreviewTheme) => string; bar?: ReactNode; className?: string }

// One screen in its light theme, its dark theme laid over it from the split to the right edge.
export function PreviewCompare({ surface, brand, draftTheme, coworkerImageUrls, path, bar, className }: PreviewCompareProps) {
    const t = useTranslations('organization.brand.compare')
    const [split, setSplit] = useState(50)
    const [dragging, setDragging] = useState(false)

    const moveTo = (event: PointerEvent<HTMLDivElement>) => {
        const box = event.currentTarget.getBoundingClientRect()
        setSplit(clampSplit(((event.clientX - box.left) / box.width) * 100))
    }
    const startDrag = (event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        setDragging(true)
        moveTo(event)
    }
    const nudge = (event: KeyboardEvent<HTMLDivElement>) => {
        const next = { ArrowLeft: split - SPLIT_STEP, ArrowDown: split - SPLIT_STEP, ArrowRight: split + SPLIT_STEP, ArrowUp: split + SPLIT_STEP, Home: 0, End: 100 }[event.key]
        if (next === undefined) return
        event.preventDefault()
        setSplit(clampSplit(next))
    }

    return (
        <Browser address={addressOf(brand)} bar={bar} className={className}>
            <div dir="ltr" onPointerDown={startDrag} onPointerMove={event => dragging && moveTo(event)} onPointerUp={() => setDragging(false)} onPointerCancel={() => setDragging(false)} className="relative cursor-ew-resize touch-pan-y select-none">
                <PreviewFrame surface={surface} theme="light" brand={brand} draftTheme={draftTheme} coworkerImageUrls={coworkerImageUrls} path={path} width={PREVIEW_WIDTH} className="aspect-[2]" />
                <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${split}%)` }}>
                    <PreviewFrame surface={surface} theme="dark" brand={brand} draftTheme={draftTheme} coworkerImageUrls={coworkerImageUrls} path={path} width={PREVIEW_WIDTH} className="size-full" />
                </div>
                <div className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.15),0_0_12px_rgb(0_0_0/0.35)]" style={{ left: `${split}%` }}>
                    <div role="slider" tabIndex={0} aria-label={t('handle')} aria-orientation="horizontal" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(split)} aria-valuetext={t('handleValue', { light: Math.round(split), dark: 100 - Math.round(split) })} onKeyDown={nudge} className="pointer-events-auto absolute top-1/2 left-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center rounded-full bg-white text-black shadow-md ring-1 ring-black/10 outline-none focus-visible:ring-2 focus-visible:ring-brand [&_svg]:size-4">
                        <GripVerticalIcon />
                    </div>
                    <CompareLabel icon={<SunIcon />} label={t('light')} hidden={split < LABEL_HIDDEN_UNDER} className="right-6" />
                    <CompareLabel icon={<MoonIcon />} label={t('dark')} hidden={100 - split < LABEL_HIDDEN_UNDER} className="left-6" />
                </div>
            </div>
        </Browser>
    )
}

function clampSplit(value: number) {
    return Math.min(100, Math.max(0, value))
}

function CompareLabel({ icon, label, hidden, className }: { icon: ReactNode; label: string; hidden: boolean; className: string }) {
    return (
        <span className={cn('absolute top-1/2 flex -translate-y-1/2 items-center whitespace-nowrap gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white ring-1 ring-white/20 backdrop-blur-sm transition-opacity [&_svg]:size-3', hidden && 'opacity-0', className)}>
            {icon}
            {label}
        </span>
    )
}
