'use client'

import { AnimatePresence, motion } from 'motion/react'
import { usePrefersReducedMotion } from '@rerun/ui/motion'

import { FLOAT_CORNER_CLASSES, FLOAT_SIZE_CLASSES, floatSizeStyle } from '@/components/foreman/placement-classes'
import type { ForemanPlacement } from '@/lib/foreman-layout'
import { cn } from '@/lib/utils'
import { useForemanStore } from '@/stores/foreman.store'

/** The dock bands take the track minus the `md:p-2` gutter that borders it on the board side. */
function targetClasses(target: ForemanPlacement): string {
    if (target.mode === 'dock') return cn('md:inset-y-2 md:w-[calc(var(--foreman-dock-track)-8px)]', target.side === 'left' ? 'md:start-2' : 'md:end-2')
    return cn(FLOAT_SIZE_CLASSES, FLOAT_CORNER_CLASSES[target.corner])
}

/** The ghost of the place where the column held by its header will land if dropped. */
export function ForemanDropPreview() {
    const target = useForemanStore(state => state.dropTarget)
    const reduceMotion = usePrefersReducedMotion()

    return (
        <AnimatePresence>
            {target && (
                <motion.div
                    aria-hidden
                    layout={!reduceMotion}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: reduceMotion ? 0 : 0.18, ease: 'easeOut' }}
                    style={{ ...(target.mode === 'float' ? floatSizeStyle(target) : null), borderRadius: 14 }}
                    className={cn('pointer-events-none fixed z-40 hidden border-2 border-primary/40 bg-primary/5 md:block', targetClasses(target))}
                />
            )}
        </AnimatePresence>
    )
}
