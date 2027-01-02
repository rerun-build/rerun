import { hashedBuddyLook } from '@rerun/ui/iso-grid'
import type { ComponentType } from 'react'

import { BarChart3Icon, BriefcaseIcon, CalendarIcon, HeartIcon, KanbanIcon, ShoppingBagIcon, StarIcon, TableIcon, UsersIcon, WalletIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { Workapp, WorkappIconName } from './types'

export const WORKAPP_GLYPHS: Record<WorkappIconName, ComponentType<{ className?: string }>> = {
    wallet: WalletIcon,
    kanban: KanbanIcon,
    calendar: CalendarIcon,
    users: UsersIcon,
    bag: ShoppingBagIcon,
    chart: BarChart3Icon,
    table: TableIcon,
    briefcase: BriefcaseIcon,
    heart: HeartIcon,
    star: StarIcon,
}

const SIZES = {
    xs: { tile: 'size-5 rounded-[6px]', glyph: 'size-3' },
    sm: { tile: 'size-6 rounded-[7px]', glyph: 'size-3.5' },
    md: { tile: 'size-9 rounded-[10px]', glyph: 'size-5' },
    lg: { tile: 'size-14 rounded-[15px]', glyph: 'size-7' },
    xl: { tile: 'size-16 rounded-[18px]', glyph: 'size-8' },
} as const

export type WorkappIconSize = keyof typeof SIZES

export const workappColor = (workapp: Pick<Workapp, 'slug' | 'color'>) => workapp.color ?? hashedBuddyLook(workapp.slug).color

/** What a Workapp looks like everywhere: its glyph in white on a tile of its colour, from the coworkers' palette. */
export function WorkappIcon({ workapp, size = 'md', className }: { workapp: Pick<Workapp, 'slug' | 'icon' | 'color'>; size?: WorkappIconSize; className?: string }) {
    const Glyph = WORKAPP_GLYPHS[workapp.icon]
    const { tile, glyph } = SIZES[size]
    return (
        <span aria-hidden className={cn('flex shrink-0 items-center justify-center text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.28),inset_0_-1px_0_rgb(0_0_0/0.12)]', tile, className)} style={{ backgroundColor: workappColor(workapp) }}>
            <Glyph className={glyph} />
        </span>
    )
}
