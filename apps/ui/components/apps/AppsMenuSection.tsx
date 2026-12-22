'use client'

import type { ComponentType } from 'react'
import { useTranslations } from 'next-intl'
import { Appear, staggerDelay } from '@rerun/ui/motion'
import { LinkedInIcon, SlackIcon, WhatsAppIcon, XIcon } from '@rerun/ui/experts'
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { ShaderBand } from '@/components/ui/shader-band'
import { appInfo } from '@/lib/apps/catalog'
import type { AppSlug } from '@/lib/apps/types'

const MENU_GLYPHS: Record<AppSlug, Glyph> = { linkedin: LinkedInIcon, whatsapp: WhatsAppIcon, slack: SlackIcon }

// Shades of each app's own colour, in hex for the shader: the back first, then the ones its grain moves
// through. One hue each, a few steps apart, so the tile never drifts to another colour while the menu stays open.
const APP_COLORS: Record<AppSlug, string[]> = {
    linkedin: ['#0a5fb5', '#0a66c2', '#1670cc'],
    whatsapp: ['#21c25e', '#25d366', '#30da70'],
    slack: ['#441348', '#4a154b', '#521a54'],
}

type Glyph = ComponentType<{ className?: string }>

// The apps sold per call on the Rerun credit that have a button of their own, by catalogue slug.
const CREDIT_SOLD_LOOKS: Record<string, { glyph: Glyph; colors: string[] }> = {
    x: { glyph: XIcon, colors: ['#262626', '#2e2e2e', '#363636'] },
}

type MenuCreditSoldApp = { slug: string; name: string }

// The workspace menu's own place for the paid apps offered to the workspace, with or without an account:
// one button per app, in the app's colour.
export function AppsMenuSection({ apps, creditSold = [], onOpen, onOpenCreditSold }: { apps: AppSlug[]; creditSold?: MenuCreditSoldApp[]; onOpen: (slug: AppSlug) => void; onOpenCreditSold?: (slug: string) => void }) {
    const t = useTranslations('apps.menu')
    const sold = creditSold.filter(app => CREDIT_SOLD_LOOKS[app.slug])
    const count = apps.length + sold.length
    if (count === 0) return null

    return (
        <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t('label')}</DropdownMenuLabel>
            <div className="grid gap-1 px-1 pb-1" style={{ gridTemplateColumns: `repeat(${Math.min(count, 4)}, minmax(0, 1fr))` }}>
                {apps.map((slug, index) => (
                    <Appear key={slug} preset="rise" delay={staggerDelay(index + 1)}>
                        <MenuAppButton label={appInfo(slug).name} glyph={MENU_GLYPHS[slug]} colors={APP_COLORS[slug]} onSelect={() => onOpen(slug)} />
                    </Appear>
                ))}
                {sold.map((app, index) => (
                    <Appear key={app.slug} preset="rise" delay={staggerDelay(apps.length + index + 1)}>
                        <MenuAppButton label={app.name} glyph={CREDIT_SOLD_LOOKS[app.slug].glyph} colors={CREDIT_SOLD_LOOKS[app.slug].colors} onSelect={() => onOpenCreditSold?.(app.slug)} />
                    </Appear>
                ))}
            </div>
        </>
    )
}

function MenuAppButton({ label, glyph: Glyph, colors, onSelect }: { label: string; glyph: Glyph; colors: string[]; onSelect: () => void }) {
    return (
        <DropdownMenuItem
            onSelect={onSelect}
            aria-label={label}
            className="relative h-9 items-center justify-center overflow-hidden rounded-lg text-white shadow-(--relief-colour) transition-[box-shadow,translate] ease-standard duration-(--motion-fast) focus:bg-transparent focus:text-white focus:shadow-(--relief-colour-hover) active:translate-y-px not-data-[variant=destructive]:focus:**:text-white"
        >
            <ShaderBand colors={colors} fade={false} grain="light" />
            {/* Above the grain, which would hide the button's inner light. */}
            <span aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit] bg-white/0 shadow-(--relief-colour) transition-colors ease-standard duration-(--motion-fast) group-focus/dropdown-menu-item:bg-white/15 group-data-highlighted/dropdown-menu-item:bg-white/15" />
            <Glyph className="relative size-4!" />
        </DropdownMenuItem>
    )
}
