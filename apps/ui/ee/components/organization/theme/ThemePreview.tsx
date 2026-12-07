'use client'

import type { Brand, OrganizationTheme, ThemeMode } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { PreviewSurface, PreviewTheme } from '@/ee/lib/organizations/console-routes'
import { ChevronDownIcon, LayoutGridIcon, LockIcon, LogInIcon, MessageSquareIcon, MoonIcon, SquareIcon, SunIcon, SunMoonIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { addressOf } from '../BrandScreenPreview'
import { Browser } from '../Browser'
import { PreviewCompare } from '../PreviewCompare'
import { PreviewFrame } from '../PreviewFrame'

export type PreviewMode = ThemeMode | 'split'

const PREVIEW_SURFACES_SHOWN: PreviewSurface[] = ['app', 'components', 'dialog', 'auth']
const SURFACE_ICON: Record<PreviewSurface, ReactNode> = { app: <MessageSquareIcon />, components: <LayoutGridIcon />, dialog: <SquareIcon />, auth: <LogInIcon /> }
const SURFACE_PATH: Record<PreviewSurface, string> = { app: '/', components: '/components', dialog: '/invite', auth: '/sign-in' }
const MODE_ICON: Record<PreviewMode, ReactNode> = { light: <SunIcon />, dark: <MoonIcon />, split: <SunMoonIcon /> }
const MODES: PreviewMode[] = ['light', 'dark', 'split']
const PREVIEW_WIDTH = 1180

type ThemePreviewProps = {
    brand: Brand
    draft: OrganizationTheme
    surface: PreviewSurface
    onSurface: (surface: PreviewSurface) => void
    mode: PreviewMode
    onMode: (mode: PreviewMode) => void
    path?: (surface: PreviewSurface, theme: PreviewTheme) => string
}

// The product's own screens wearing the theme being edited, and what picks the screen and the mode.
export function ThemePreview(props: ThemePreviewProps) {
    const { brand, draft, surface, mode, path } = props
    const chrome = <AddressPickerBar {...props} />
    return mode === 'split' ? (
        <PreviewCompare key={surface} surface={surface} brand={brand} draftTheme={draft} path={path} bar={chrome} />
    ) : (
        <Browser address={addressOf(brand)} bar={chrome}>
            <PreviewFrame surface={surface} theme={mode} brand={brand} draftTheme={draft} path={path} width={PREVIEW_WIDTH} className="aspect-[2]" />
        </Browser>
    )
}

function useLabels() {
    const t = useTranslations('organization.theme')
    return { surface: (value: PreviewSurface) => t(`surfaces.${value}`), mode: (value: PreviewMode) => (value === 'split' ? t('split') : t(value)), t }
}

function ModeIcons({ mode, onMode }: Pick<ThemePreviewProps, 'mode' | 'onMode'>) {
    const { mode: label, t } = useLabels()
    return (
        <div role="radiogroup" aria-label={t('previewMode')} className="flex items-center gap-0.5">
            {MODES.map(value => (
                <button key={value} type="button" role="radio" aria-checked={mode === value} aria-label={label(value)} title={label(value)} onClick={() => onMode(value)} className={cn('flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground [&_svg]:size-3.5', mode === value && 'bg-accent text-foreground')}>
                    {MODE_ICON[value]}
                </button>
            ))}
        </div>
    )
}

// The address is the page picker, as a builder's page menu; the mode at the end of the bar.
function AddressPickerBar({ brand, surface, onSurface, mode, onMode }: ThemePreviewProps) {
    const { surface: label, t } = useLabels()
    return (
        <div className="grid h-10 shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-border px-2 sm:grid-cols-[1fr_minmax(0,auto)_1fr]">
            <span className="hidden sm:block" />
            <DropdownMenu>
                <DropdownMenuTrigger className="flex h-7 max-w-full min-w-0 items-center gap-1.5 justify-self-start sm:justify-self-center rounded-md bg-muted px-3 text-xs text-muted-foreground hover:text-foreground">
                    <LockIcon className="size-3 shrink-0" />
                    <span className="truncate">
                        {addressOf(brand)}
                        <span className="text-foreground">{SURFACE_PATH[surface]}</span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-foreground">· {label(surface)}</span>
                    <ChevronDownIcon className="size-3.5 shrink-0" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="center">
                    <DropdownMenuRadioGroup value={surface} onValueChange={value => onSurface(value as PreviewSurface)}>
                        {PREVIEW_SURFACES_SHOWN.map(value => (
                            <DropdownMenuRadioItem key={value} value={value}>
                                {SURFACE_ICON[value]}
                                {label(value)}
                                <span className="ms-auto ps-4 font-mono text-xs text-muted-foreground">{SURFACE_PATH[value]}</span>
                            </DropdownMenuRadioItem>
                        ))}
                    </DropdownMenuRadioGroup>
                </DropdownMenuContent>
            </DropdownMenu>
            <div className="justify-self-end" aria-label={t('previewMode')}>
                <ModeIcons mode={mode} onMode={onMode} />
            </div>
        </div>
    )
}
