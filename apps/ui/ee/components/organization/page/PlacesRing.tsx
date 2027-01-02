'use client'

import { Gauge } from '@rerun/ui/primitives'
import Link from 'next/link'

import { TooltipLabeled } from '@/components/ui/tooltip'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'

// The workspaces of the plan, as a small ring beside what opens another.
export function PlacesRing({ taken, max, label }: { taken: number; max: number; label: string }) {
    return (
        <TooltipLabeled label={label}>
            <Link href={CONSOLE_SECTIONS.billing!} aria-label={label} className="flex h-9 items-center gap-1.5 rounded-md px-1.5 text-sm text-muted-foreground tabular-nums transition-colors duration-(--motion-fast) ease-standard hover:text-foreground">
                <Gauge ratio={taken / max} strokeWidth={2.25} className="size-4" />
                {taken}/{max}
            </Link>
        </TooltipLabeled>
    )
}
