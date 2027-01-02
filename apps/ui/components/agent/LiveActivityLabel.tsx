'use client'

import { takeLivePhase } from '@rerun/contracts'
import { TextShimmer } from '@rerun/ui'
import { MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useLayoutEffect, useState } from 'react'

const SHIMMER_SECONDS = 2

/** Where what is at work stands in every movement, null until it has its place. */
export function useLivePhase(id: string): number | null {
    const [phase, setPhase] = useState<number | null>(null)
    useLayoutEffect(() => {
        const place = takeLivePhase(id)
        // eslint-disable-next-line react-hooks/set-state-in-effect -- taken while rendering, a place would be lost with a render React drops
        setPhase(place.phase)
        return place.release
    }, [id])
    return phase
}

// Counted on the page's clock, not from the moment it came: cards that come one by one keep their distance.
export const onPageClock = (phase: number, seconds: number) => (phase + performance.now() / (seconds * 1000)) % 1

function ShimmeringLabel({ phase, label }: { phase: number; label: string }) {
    const [start] = useState(() => onPageClock(phase, SHIMMER_SECONDS))
    return (
        <TextShimmer duration={SHIMMER_SECONDS} delay={-start * SHIMMER_SECONDS} className="truncate">
            {label}
        </TextShimmer>
    )
}

/** What a coworker does right now, in moving text: each new label rises in the place of the last. Its parent is `relative flex`. */
export function LiveActivityLabel({ phase, label }: { phase: number | null; label: string }) {
    return (
        <AnimatePresence initial={false} mode="popLayout">
            <motion.span key={label} {...MOTION.rise} className="flex min-w-0">
                {phase === null ? <span className="truncate">{label}</span> : <ShimmeringLabel phase={phase} label={label} />}
            </motion.span>
        </AnimatePresence>
    )
}
