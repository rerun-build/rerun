'use client'

import type { ReactNode } from 'react'

import { TooltipLabeled } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

/** The face that opens a chat's card, wherever that card shows. A plain button: the kit's shrinks every svg inside it to an icon's size. */
export function CardToggle({ label, avatar, open, onToggle }: { label: string; avatar: ReactNode; open: boolean; onToggle: () => void }) {
    return (
        <TooltipLabeled label={label}>
            <button
                type="button"
                aria-label={label}
                aria-pressed={open}
                onClick={onToggle}
                className={cn('flex size-9 shrink-0 items-center justify-center rounded-md transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 dark:hover:bg-muted/50', open && 'bg-accent')}
            >
                {avatar}
            </button>
        </TooltipLabeled>
    )
}
