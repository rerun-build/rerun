'use client'

import { animate, motion, useDragControls, useMotionValue } from 'motion/react'
import type { ComponentProps, ReactNode } from 'react'

import { cn } from '../cn'
import { MOTION, TRANSITION } from '../motion'

const CLOSE_DISTANCE = 120
const CLOSE_SPEED = 600

export const SHEET_SCRIM = 'fixed inset-0 z-50 bg-black/10 supports-backdrop-filter:backdrop-blur-xs'

type SheetPanelProps = Omit<ComponentProps<typeof motion.div>, 'children'> & {
    onClose: () => void
    bodyClassName?: string
    children: ReactNode
}

// A panel from the bottom edge, where a thumb reaches it: a swipe down on its grip puts it away,
// released short of that it settles back. Drawn as the `asChild` of a Radix content, it takes its props.
export function SheetPanel({ onClose, className, bodyClassName, style, children, ...props }: SheetPanelProps) {
    const drag = useDragControls()
    const y = useMotionValue(0)
    return (
        <motion.div
            {...MOTION.sheet}
            {...props}
            style={{ ...style, y }}
            drag="y"
            dragControls={drag}
            dragListener={false}
            dragConstraints={{ top: 0 }}
            dragElastic={0}
            dragMomentum={false}
            onDragEnd={(_, info) => {
                if (info.offset.y > CLOSE_DISTANCE || info.velocity.y > CLOSE_SPEED) onClose()
                else animate(y, 0, TRANSITION.base)
            }}
            className={cn('fixed inset-x-0 bottom-0 z-50 flex max-h-[88dvh] flex-col rounded-t-3xl bg-popover pb-[env(safe-area-inset-bottom)] text-popover-foreground shadow-(--shadow-popover) outline-hidden', className)}
        >
            <div onPointerDown={event => drag.start(event)} className="flex shrink-0 cursor-grab touch-none justify-center pt-2.5 pb-2">
                <span className="h-1 w-9 rounded-full bg-muted-foreground/30" />
            </div>
            <div className={cn('min-h-0 overflow-y-auto overscroll-contain px-3 pb-4', bodyClassName)}>{children}</div>
        </motion.div>
    )
}
