'use client'

import { AnimatePresence, motion } from 'motion/react'

import { cn } from '../cn'
import { MOTION } from '../motion'

// The mark of a row that is one choice among several (a `PanelRow` whose click picks it): a ring, and its dot
// once it is the one.
export function RadioDot({ on, className }: { on: boolean; className?: string }) {
    return (
        <span aria-hidden className={cn('flex size-[1.125rem] shrink-0 items-center justify-center rounded-full ring-inset transition-shadow duration-(--motion-fast) ease-standard', on ? 'ring-[1.5px] ring-foreground' : 'ring-1 ring-input', className)}>
            <AnimatePresence initial={false}>{on && <motion.span key="on" {...MOTION.pop} className="size-2 rounded-full bg-foreground" />}</AnimatePresence>
        </span>
    )
}
