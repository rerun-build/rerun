'use client'

import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'
import { useUiDirection } from '../locale'
import { DISTANCE, TRANSITION } from '../motion/tokens'

// Step transitions slide in the direction of travel (forward → in from the reading end, back → in from
// its start) so moving between steps reads as motion rather than an abrupt swap.
export const STEP_TRANSITION = TRANSITION.fast

const bodyVariants = {
    enter: (dir: number) => ({ opacity: 0, x: dir * DISTANCE.slide }),
    center: { opacity: 1, x: 0 },
    exit: (dir: number) => ({ opacity: 0, x: dir * -DISTANCE.slide }),
}

const headerVariants = {
    enter: (dir: number) => ({ opacity: 0, y: dir * DISTANCE.rise }),
    center: { opacity: 1, y: 0 },
    exit: (dir: number) => ({ opacity: 0, y: dir * -DISTANCE.rise }),
}

const VARIANTS = { body: bodyVariants, header: headerVariants }

// `popLayout` lays the next step in place while the last one fades out over it, instead of waiting: no
// blank between two steps of a page whose neighbours stay where they are.
export function StepTransition({ stepKey, direction, variant = 'body', mode = 'wait', className, children }: { stepKey: string | number; direction: number; variant?: 'body' | 'header'; mode?: 'wait' | 'popLayout'; className?: string; children: ReactNode }) {
    const readingDirection = useUiDirection()
    const travel = variant === 'body' && readingDirection === 'rtl' ? -direction : direction
    return (
        <AnimatePresence mode={mode} custom={travel} initial={false}>
            <motion.div key={stepKey} custom={travel} variants={VARIANTS[variant]} initial="enter" animate="center" exit="exit" transition={STEP_TRANSITION} className={className}>
                {children}
            </motion.div>
        </AnimatePresence>
    )
}
