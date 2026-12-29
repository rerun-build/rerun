'use client'

import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'

import { cn } from '../cn'
import { MOTION } from '../motion/presets'
import { Stripes } from '../primitives/stripes'

const STRIPES_INK = 'color-mix(in oklab, var(--foreground) 6%, transparent)'

const TONE = { muted: 'text-muted-foreground', strong: 'text-foreground', error: 'text-destructive' } as const

/**
 * The one bar of actions at the bottom of a page: what is going on at the start, what to do about it at
 * the end. It floats over the page while it scrolls. Put it last inside the scrolling element. A page with
 * padding at its bottom gives it in `--page-end`: the bar crosses it, at the same height on a short page as
 * on a long one.
 */
export function ActionBar({
    open = true,
    status,
    statusKey,
    tone = 'muted',
    children,
    className,
}: {
    open?: boolean
    status: ReactNode
    /** One status fades into the next when this changes. */
    statusKey?: string
    tone?: keyof typeof TONE
    /** The buttons, the main one last. */
    children?: ReactNode
    className?: string
}) {
    return (
        <AnimatePresence>
            {/* It holds its own height at the end of the page, two lines on a phone included, so it never hides the last field. */}
            {open && (
                <motion.div key="bar" className={cn('pointer-events-none sticky bottom-0 z-10 mt-auto mb-[calc(var(--page-end,0px)*-1)] shrink-0 px-3 pt-6 pb-3', className)}>
                    <motion.div
                        {...MOTION.lift}
                        className="pointer-events-auto relative flex flex-wrap items-center gap-x-3 gap-y-1 overflow-hidden rounded-xl bg-muted p-2 ps-4 text-sm shadow-[var(--relief-subtle),0_2px_6px_-2px_rgb(0_0_0/0.12),0_10px_24px_-10px_rgb(0_0_0/0.3)] ring-1 ring-foreground/12"
                    >
                        <Stripes fade="vertical" color={STRIPES_INK} band={4} period={9} />
                        <AnimatePresence mode="popLayout" initial={false}>
                            <motion.div key={statusKey ?? 'status'} {...MOTION.fade} role="status" className={cn('relative flex min-h-7 min-w-0 flex-1 basis-32 items-center gap-2', TONE[tone])}>
                                {status}
                            </motion.div>
                        </AnimatePresence>
                        {children && <div className="relative ms-auto flex shrink-0 items-center gap-1.5">{children}</div>}
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    )
}
