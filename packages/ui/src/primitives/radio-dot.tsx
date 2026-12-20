'use client'

import { AnimatePresence, motion } from 'motion/react'

import { cn } from '../cn'
import { CheckIcon } from '../icons'
import { MOTION } from '../motion'

// The mark of a row that is one choice among several (a `PanelRow` whose click picks it): a ring,
// filled with a check once it is the one.
export function RadioDot({ on, className }: { on: boolean; className?: string }) {
    return (
        <span aria-hidden className={cn('flex size-4 shrink-0 items-center justify-center rounded-full transition-colors duration-(--motion-fast) ease-standard', on ? 'bg-foreground text-background' : 'ring-1 ring-input ring-inset', className)}>
            <AnimatePresence initial={false}>
                {on && (
                    <motion.span key="on" {...MOTION.pop} className="flex">
                        <CheckIcon className="size-2.5" />
                    </motion.span>
                )}
            </AnimatePresence>
        </span>
    )
}
