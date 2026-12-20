'use client'

import { motion } from 'motion/react'
import { MOTION } from '@rerun/ui/motion'
import { type CSSProperties, type ReactNode, useRef, useState } from 'react'

import { SidePanelResizeHandle } from '@/components/layout/SidePanelResizeHandle'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { useDetailsBesideChat } from '@/components/workspace-view/useDetailsOpen'
import { isTypingTarget } from '@/lib/typing-target'
import { DETAILS_COLUMN_WIDTH } from '@/lib/workspace-view'
import { cn } from '@/lib/utils'

// The closed room without its own transition: a column swapped with whoever takes the middle closes at once.
const { transition: NARROWING, ...NARROW } = MOTION.widen.exit

type DetailsColumnProps = {
    label: string
    open: boolean
    // Opened or closed by its toggle: it slides. Mounted with the page, or swapped with whoever takes the
    // middle, it is simply there or gone.
    slideIn: boolean
    onClose: () => void
    children: ReactNode
}

/**
 * The right column of the Simple view, beside whoever holds the middle. From `xl` it is a surface of its
 * own raised on the frame beside the chat, and its left edge resizes it; under `xl` it is a Sheet over the chat.
 *
 * Beside the chat it stays mounted once opened, so opening it again draws nothing new. Its room widens
 * and narrows while the column keeps its own width, cut by that room's edge: the chat follows the
 * card's edge on every frame, and nothing empty ever shows between them.
 */
export function DetailsColumn({ label, open, slideIn, onClose, children }: DetailsColumnProps) {
    const columnRef = useRef<HTMLElement>(null)
    const besideChat = useDetailsBesideChat()
    // Holds the column's room until it has slid out.
    const [inFlow, setInFlow] = useState(open)
    if (open && !inFlow) setInFlow(true)
    // Open and done widening: the room stops clipping, so the resize grip past the column's edge can be reached.
    const [resting, setResting] = useState(open)
    if (!open && resting) setResting(false)

    if (!besideChat) {
        // The page's colour, as beside the chat: the sticky headings of the lists inside are painted with it.
        return (
            <Sheet open={open} onOpenChange={next => !next && onClose()}>
                <SheetContent
                    side="right"
                    showCloseButton={false}
                    aria-describedby={undefined}
                    onEscapeKeyDown={event => isTypingTarget(event.target) && event.preventDefault()}
                    className="gap-0 bg-background p-0 data-[side=right]:w-[calc(100%-3rem)] data-[side=right]:sm:max-w-[400px]"
                >
                    <SheetTitle className="sr-only">{label}</SheetTitle>
                    {children}
                </SheetContent>
            </Sheet>
        )
    }

    return (
        <motion.div
            initial={slideIn ? MOTION.widen.initial : false}
            animate={open ? MOTION.widen.animate : NARROW}
            transition={!slideIn ? { duration: 0 } : open ? MOTION.widen.transition : NARROWING}
            onAnimationComplete={() => (open ? setResting(true) : setInFlow(false))}
            className={cn('flex shrink-0', !resting && 'overflow-hidden', !inFlow && 'hidden')}
        >
            <aside
                aria-label={label}
                aria-hidden={!open || undefined}
                inert={!open}
                ref={columnRef}
                style={{ '--details-width': `${DETAILS_COLUMN_WIDTH.defaultWidth}px` } as CSSProperties}
                className="relative my-2 me-2 flex w-(--details-width) max-w-[45vw] shrink-0 flex-col rounded-shell bg-shell-surface shadow-shell [--background:var(--shell-surface)] [--border:var(--shell-line)]"
            >
                <SidePanelResizeHandle panelRef={columnRef} config={DETAILS_COLUMN_WIDTH} widthVar="--details-width" />
                {/* The grip sits past the column's edge, so only the content is clipped to the rounded corners. */}
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[inherit]">{children}</div>
            </aside>
        </motion.div>
    )
}
