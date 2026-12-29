'use client'

import { motion, useScroll, useTransform } from 'motion/react'
import { useRef, type ReactNode } from 'react'

const RAIL = 'absolute top-2 bottom-0 start-[5px] w-px md:start-[calc(14rem+5px)]'

// The line of the weeks, drawn as the page is read.
export function ClientChangelogTimeline({ children }: { children: ReactNode }) {
    const trackRef = useRef<HTMLDivElement>(null)
    const { scrollYProgress } = useScroll({ target: trackRef, offset: ['start 50%', 'end 50%'] })
    return (
        <div ref={trackRef} className="relative">
            <div aria-hidden className={`${RAIL} bg-border`} />
            <motion.div aria-hidden className={`${RAIL} origin-top bg-foreground`} style={{ scaleY: scrollYProgress }} />
            {children}
        </div>
    )
}

export function TimelineDot() {
    const dotRef = useRef<HTMLSpanElement>(null)
    const { scrollYProgress } = useScroll({ target: dotRef, offset: ['start 50%', 'start 45%'] })
    const scale = useTransform(scrollYProgress, [0, 1], [0.6, 1])
    return (
        <span ref={dotRef} aria-hidden className="absolute start-0 top-[5px] z-10 flex size-[11px] items-center justify-center rounded-full border border-border bg-background md:start-[14rem] md:top-2">
            <motion.span className="size-full rounded-full bg-foreground" style={{ opacity: scrollYProgress, scale }} />
        </span>
    )
}
