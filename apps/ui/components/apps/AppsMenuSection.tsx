'use client'

import type { ComponentType } from 'react'
import { useTranslations } from 'next-intl'
import { Appear, staggerDelay } from '@rerun/ui/motion'
import { LinkedInIcon, SlackIcon, WhatsAppIcon } from '@rerun/ui/experts'
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { ShaderBand } from '@/components/ui/shader-band'
import { appInfo } from '@/lib/apps/catalog'
import type { AppSlug } from '@/lib/apps/types'

const MENU_GLYPHS: Record<AppSlug, ComponentType<{ className?: string }>> = { linkedin: LinkedInIcon, whatsapp: WhatsAppIcon, slack: SlackIcon }

// Shades of each app's own colour, in hex for the shader: the back first, then the ones its grain moves
// through. One hue each, a few steps apart, so the tile never drifts to another colour while the menu stays open.
const APP_COLORS: Record<AppSlug, string[]> = {
    linkedin: ['#0a5fb5', '#0a66c2', '#1670cc'],
    whatsapp: ['#21c25e', '#25d366', '#30da70'],
    slack: ['#441348', '#4a154b', '#521a54'],
}

// The workspace menu's own place for the paid apps offered to the workspace, with or without an account:
// one button per app, in the app's colour.
export function AppsMenuSection({ apps, onOpen }: { apps: AppSlug[]; onOpen: (slug: AppSlug) => void }) {
    const t = useTranslations('apps.menu')

    return (
        <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t('label')}</DropdownMenuLabel>
            <div className="grid gap-1 px-1 pb-1" style={{ gridTemplateColumns: `repeat(${Math.min(apps.length, 3)}, minmax(0, 1fr))` }}>
                {apps.map((slug, index) => (
                    <Appear key={slug} preset="rise" delay={staggerDelay(index + 1)}>
                        <AppButton slug={slug} onOpen={onOpen} />
                    </Appear>
                ))}
            </div>
        </>
    )
}

function AppButton({ slug, onOpen }: { slug: AppSlug; onOpen: (slug: AppSlug) => void }) {
    const Glyph = MENU_GLYPHS[slug]
    const info = appInfo(slug)

    return (
        <DropdownMenuItem
            onSelect={() => onOpen(slug)}
            aria-label={info.name}
            className="relative h-9 items-center justify-center overflow-hidden rounded-lg text-white shadow-(--relief-colour) transition-[box-shadow,translate] ease-standard duration-(--motion-fast) focus:bg-transparent focus:text-white focus:shadow-(--relief-colour-hover) active:translate-y-px not-data-[variant=destructive]:focus:**:text-white"
        >
            <ShaderBand colors={APP_COLORS[slug]} fade={false} grain="light" />
            {/* Above the grain, which would hide the button's inner light. */}
            <span aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit] bg-white/0 shadow-(--relief-colour) transition-colors ease-standard duration-(--motion-fast) group-focus/dropdown-menu-item:bg-white/15 group-data-highlighted/dropdown-menu-item:bg-white/15" />
            <Glyph className="relative size-4!" />
        </DropdownMenuItem>
    )
}
