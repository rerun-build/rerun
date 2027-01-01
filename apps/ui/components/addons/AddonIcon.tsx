'use client'

import { Icon } from '@/components/ui/icon'
import { CameraIcon, MailIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { LinkedInIcon, SlackIcon, TeamsIcon, TelegramIcon, WhatsAppIcon, XIcon } from '@rerun/ui/experts'
import type { ComponentType } from 'react'
import type { AddonSlug } from './addon'

type Look = { glyph: ComponentType<{ className?: string }>; color?: string; own?: boolean }

const LOOKS: Record<AddonSlug, Look> = {
    linkedin: { glyph: LinkedInIcon, color: '#0a66c2' },
    whatsapp: { glyph: WhatsAppIcon, color: '#25d366' },
    email: { glyph: MailIcon, own: true },
    meetings: { glyph: CameraIcon, own: true },
    slack: { glyph: SlackIcon, color: '#4a154b' },
    teams: { glyph: TeamsIcon, color: '#5b5fc7' },
    telegram: { glyph: TelegramIcon, color: '#229ed9' },
    x: { glyph: XIcon, color: '#000000' },
}

const SIZES = {
    xs: 'size-5 rounded-md [&_svg]:size-3',
    sm: 'size-8 rounded-lg [&_svg]:size-4',
    md: 'size-10 rounded-lg [&_svg]:size-5',
    lg: 'size-12 rounded-xl [&_svg]:size-6',
}

// The app's own colour once it is connected, the kit's tile before that and for what is Rerun's.
export function AddonIcon({ slug, on = true, size = 'md', className }: { slug: AddonSlug; on?: boolean; size?: keyof typeof SIZES; className?: string }) {
    const { glyph: Glyph, color, own } = LOOKS[slug]
    if (own || !on) return <Icon icon={Glyph} size={size} className={cn(!on && 'text-muted-foreground', className)} />
    return (
        <span className={cn('flex shrink-0 items-center justify-center text-white ring-1 ring-white/10 ring-inset', SIZES[size], className)} style={{ backgroundColor: color }}>
            <Glyph />
        </span>
    )
}
