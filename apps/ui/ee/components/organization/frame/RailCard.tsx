'use client'

import { MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { XIcon } from '@/lib/icons'

type RailCardProps = { marks?: ReactNode; title: string; line?: ReactNode; action: ReactNode; closeLabel: string; onClose: () => void }

// A card at the foot of the rail, inside an `AnimatePresence`. Its line goes on a short screen, so the list above keeps
// its room.
export function RailCard({ marks, title, line, action, closeLabel, onClose }: RailCardProps) {
    return (
        <motion.div {...MOTION.collapse} className="overflow-hidden">
            <div className="relative mb-2 flex flex-col gap-2 rounded-xl bg-background p-3 shadow-xs ring-1 ring-border">
                <Button variant="ghost" size="icon-xs" aria-label={closeLabel} onClick={onClose} className="absolute end-1.5 top-1.5 text-muted-foreground">
                    <XIcon />
                </Button>
                {marks && (
                    <span aria-hidden className="flex items-center gap-1.5">
                        {marks}
                    </span>
                )}
                <div className="space-y-0.5 pe-4">
                    <p className="text-sm font-medium text-pretty">{title}</p>
                    {line && <p className="text-xs text-pretty text-muted-foreground [@media(max-height:820px)]:hidden">{line}</p>}
                </div>
                {action}
            </div>
        </motion.div>
    )
}
