'use client'

import { usePrefersReducedMotion } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

type CornerCardProps = {
    onOpen: () => void
    onDismiss: () => void
    dismissLabel: string
    /** Drawn under the card, inside its frame: the cards stacked behind it. */
    behind?: ReactNode
    className?: string
    children: ReactNode
}

// A card perched in the board's corner, or at the foot of the Simple view's list: opened with a
// click on it, closed with its cross.
export function CornerCard({ onOpen, onDismiss, dismissLabel, behind, className, children }: CornerCardProps) {
    const reducedMotion = usePrefersReducedMotion()
    return (
        <motion.div
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.94 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            style={{ transformOrigin: 'bottom left' }}
            className={cn('relative w-[min(18rem,calc(100cqw-2rem))]', className)}
        >
            {behind}
            <div className="relative overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
                <button type="button" onClick={onOpen} className="block w-full text-start transition-colors hover:bg-accent">
                    {children}
                </button>
                <Button variant="ghost" size="icon-xs" aria-label={dismissLabel} onClick={onDismiss} className="absolute top-2 end-2 rounded-full bg-card shadow-sm ring-1 ring-border hover:bg-card">
                    <XIcon />
                </Button>
            </div>
        </motion.div>
    )
}
