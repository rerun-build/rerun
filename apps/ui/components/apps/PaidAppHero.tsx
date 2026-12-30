'use client'

import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import type { ComponentType, ReactNode } from 'react'
import { MOTION } from '@rerun/ui/motion'
import { BrandLogo } from '@/components/brand/BrandLogo'
import { Icon } from '@/components/ui/icon'
import { LinkedPair } from '@/components/ui/linked-pair'
import { ShaderBand } from '@/components/ui/shader-band'
import { appInfo } from '@/lib/apps/catalog'
import type { AppSlug } from '@/lib/apps/types'

// The tile keeps its own opaque face on the grain instead of letting the band show through it.
const OPAQUE_TILE = '[&>[data-slot=icon]]:[background:linear-gradient(var(--icon-tile),var(--icon-tile)),var(--popover)]'

// The top of every paid app's presentation: the app and Rerun linked, on a card of the app's grain.
// The card is drawn in the dark theme so its tiles, dots and text read on the grain in both themes.
export function PaidAppHero({ slug, name = appInfo(slug).name, icon, pitch, children }: { slug: AppSlug; name?: string; icon: ReactNode; pitch: string; children?: ReactNode }) {
    const t = useTranslations('apps')
    const { providerLabel, bandColors } = appInfo(slug)
    return (
        <div data-paid-app-hero className="dark relative isolate overflow-hidden rounded-2xl text-white">
            <ShaderBand colors={bandColors} fade={false} className="-z-10" />
            <motion.div {...MOTION.rise} className="flex flex-col items-center gap-3 px-5 pt-10 pb-8 text-center max-sm:pt-8 sm:px-8">
                <LinkedPair
                    left={<span className={OPAQUE_TILE}>{icon}</span>}
                    right={<BrandLogo size="lg" />}
                    label={t('linkedToRerun', { provider: providerLabel })}
                    className="mb-3 [--muted-foreground:white]"
                />
                <h2 className="text-xl font-semibold tracking-tight">{name}</h2>
                <p className="max-w-sm text-sm text-pretty text-white/85">{pitch}</p>
                {children}
            </motion.div>
        </div>
    )
}

export type PaidAppCapabilityItem = { key: string; icon: ComponentType<{ className?: string }>; title: string; text: string }

// What the app does, each line on the kit's striped tile.
export function PaidAppCapabilities({ items }: { items: PaidAppCapabilityItem[] }) {
    return (
        <ul className="mx-auto max-w-md space-y-3 px-2 pt-6 pb-3 sm:px-5">
            {items.map(item => (
                <li key={item.key} className="flex items-start gap-3">
                    <Icon icon={item.icon} size="sm" />
                    <span className="min-w-0">
                        <span className="block text-sm font-medium">{item.title}</span>
                        <span className="block text-xs text-pretty text-muted-foreground">{item.text}</span>
                    </span>
                </li>
            ))}
        </ul>
    )
}
