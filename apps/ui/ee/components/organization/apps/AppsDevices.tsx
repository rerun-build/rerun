'use client'

import { brandPalette, type Brand } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import type { PreviewSurface, PreviewTheme } from '@/ee/lib/organizations/console-routes'
import { cn } from '@/lib/utils'

import { Browser } from '../Browser'
import { usePageTheme } from '../BrandScreenPreview'
import { PreviewFrame } from '../PreviewFrame'
import { SquareLogo } from '../SquareLogo'

export type PreviewPath = (surface: PreviewSurface, theme: PreviewTheme) => string

const PHONE_WIDTH = 390
const DESKTOP_WIDTH = 1180

// The product itself, wearing their brand, in the frame of the device it ships to.
function LiveScreen({ surface, brand, width, previewPath, className }: { surface: PreviewSurface; brand: Brand; width: number; previewPath?: PreviewPath; className: string }) {
    const theme = usePageTheme()
    if (!theme) return <div className={cn('bg-background', className)} />
    return <PreviewFrame surface={surface} theme={theme} brand={brand} width={width} path={previewPath} className={className} />
}

export function BrandAppIcon({ brand, className }: { brand: Brand; className?: string }) {
    return <SquareLogo name={brand.name} iconUrl={brand.iconUrl} className={cn('rounded-[22.5%] shadow-sm ring-1 ring-black/5', className)} />
}

export function Phone({ brand, previewPath, className, children }: { brand: Brand; previewPath?: PreviewPath; className?: string; children?: ReactNode }) {
    return (
        <div className={cn('relative w-60 shrink-0 rounded-[2.6rem] bg-neutral-950 p-2 shadow-2xl ring-1 ring-white/10', className)}>
            <LiveScreen surface="phone" brand={brand} width={PHONE_WIDTH} previewPath={previewPath} className="aspect-[390/844] w-full overflow-hidden rounded-[2.1rem]" />
            <span aria-hidden className="absolute top-4 left-1/2 h-[18px] w-[72px] -translate-x-1/2 rounded-full bg-neutral-950" />
            {children}
        </div>
    )
}

// Their desktop app: the same product, in a window of its own, its icon in the dock.
export function DesktopWindow({ brand, previewPath, className }: { brand: Brand; previewPath?: PreviewPath; className?: string }) {
    const bar = (
        <div className="relative flex h-8 shrink-0 items-center gap-1.5 border-b border-border px-3">
            {['bg-[#ff5f57]', 'bg-[#febc2e]', 'bg-[#28c840]'].map(color => (
                <span key={color} aria-hidden className={cn('size-2.5 rounded-full', color)} />
            ))}
            <span className="absolute inset-x-16 flex items-center justify-center gap-1.5 truncate text-[11px] font-medium text-muted-foreground">
                <BrandAppIcon brand={brand} className="size-3.5 rounded-[4px] shadow-none" />
                {brand.name}
            </span>
        </div>
    )
    return (
        <Browser address="" bar={bar} className={cn('shadow-2xl', className)}>
            <LiveScreen surface="app" brand={brand} width={DESKTOP_WIDTH} previewPath={previewPath} className="aspect-[16/10] w-full" />
        </Browser>
    )
}

// Their listing on the App Store: their icon, their name, the button their clients press.
export function StoreListing({ brand, className }: { brand: Brand; className?: string }) {
    const t = useTranslations('organization.apps.offer.store')
    const { light } = brandPalette(brand.color)
    return (
        <div className={cn('flex w-72 items-center gap-3 rounded-2xl bg-background p-3 text-foreground shadow-xl ring-1 ring-border', className)}>
            <BrandAppIcon brand={brand} className="size-14" />
            <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold">{brand.name}</p>
                <p className="truncate text-xs text-muted-foreground">{t('where')}</p>
            </div>
            <span className="rounded-full px-4 py-1 text-sm font-semibold" style={{ background: light.brand, color: light.brandInk }}>
                {t('get')}
            </span>
        </div>
    )
}
