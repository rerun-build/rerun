'use client'

import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

export const SURFACE_EASE = [0.22, 1, 0.36, 1] as const

export function Scrim({ onClose }: { onClose: () => void }) {
    const t = useTranslations('agent.floating')
    return (
        <motion.button
            type="button"
            aria-label={t('backToChat')}
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: SURFACE_EASE }}
            className="absolute inset-0 z-30 bg-foreground/5 backdrop-blur-[2px]"
        />
    )
}

/** Lands under the pill that opened it and leaves the way it came. `receded` leaves it in place, behind what it opened. */
export function FloatingSurface({ receded = false, className, children }: { receded?: boolean; className?: string; children: ReactNode }) {
    return (
        <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -10 }}
            animate={receded ? { opacity: 0.35, scale: 0.97, y: 0 } : { opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -10 }}
            transition={{ duration: receded ? 0.5 : 0.26, ease: SURFACE_EASE }}
            style={{ transformOrigin: 'top center' }}
            className={cn('absolute z-40 flex flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-xl', receded && 'pointer-events-none', className)}
        >
            {children}
        </motion.div>
    )
}
