'use client'

import { TooltipDisabledReason } from '@/components/ui/tooltip'
import type { ReactNode } from 'react'

// A menu entry the caller cannot use yet (a member, or a workspace with no plan): shown disabled, with the reason on hover.
export function DisabledWithReason({ allowed, reason, className = 'flex w-full', children }: { allowed: boolean; reason: string; className?: string; children: ReactNode }) {
    if (allowed) return <>{children}</>
    return (
        <TooltipDisabledReason reason={reason} side="right" className={className}>
            {children}
        </TooltipDisabledReason>
    )
}
