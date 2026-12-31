'use client'

import { MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'

// Between the body that scrolls and the buttons: at the end of the body, a refusal lands below the fold
// of a phone and the button seems to do nothing.
export function ShareError({ error }: { error: string | null }) {
    return (
        <AnimatePresence initial={false}>
            {error && (
                <motion.div key="error" {...MOTION.collapse} className="shrink-0 overflow-hidden">
                    <p role="alert" className="px-4 pt-2 pb-4 text-xs wrap-anywhere text-destructive">
                        {error}
                    </p>
                </motion.div>
            )}
        </AnimatePresence>
    )
}
