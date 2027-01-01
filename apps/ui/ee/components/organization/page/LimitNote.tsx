'use client'

import { MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

// Why a press did nothing, unfolded under the button that was pressed: the button is never greyed. It carries the way
// out when this person can take it, else its line says who to ask.
export function LimitNote({ shown, title, line, action, className }: { shown: boolean; title: string; line?: ReactNode; action?: ReactNode; className?: string }) {
    return (
        <AnimatePresence initial={false}>
            {shown && (
                <motion.div key="note" {...MOTION.collapse} className="overflow-hidden">
                    <div role="status" className={cn('flex flex-col gap-3 rounded-xl bg-muted/60 px-4 py-3.5 text-start sm:flex-row sm:items-center sm:gap-4', className)}>
                        <div className="min-w-0 flex-1 space-y-0.5">
                            <p className="text-sm font-medium">{title}</p>
                            {line && <p className="text-xs text-pretty text-muted-foreground">{line}</p>}
                        </div>
                        {action}
                    </div>
                </motion.div>
            )}
        </AnimatePresence>
    )
}
