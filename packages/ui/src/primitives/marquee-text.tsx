'use client'

import { cn } from '../cn'
import { usePrefersReducedMotion } from '../motion'
import { readingSign } from './reading-direction'
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'

const PIXELS_PER_SECOND = 40
const MIN_DURATION_SECONDS = 2
// The share of a cycle spent moving: the keyframes of `marquee-text` hold still for the rest.
const MOVING_SHARE = 0.7

type Run = { shift: number; duration: number }

// One line of text cut by an ellipsis that, when it does not fit, scrolls to its end and back while
// the pointer is over it or over the option that holds it, or while the keyboard is on that option
// (rules of `.marquee-text` in styles.css). Less motion: no scrolling, the full text goes into the
// native tooltip.
export function MarqueeText({ children, className }: { children: string; className?: string }) {
    const ref = useRef<HTMLSpanElement>(null)
    const [run, setRun] = useState<Run | null>(null)
    const reducedMotion = usePrefersReducedMotion()

    useLayoutEffect(() => {
        const el = ref.current
        if (!el) return
        const measure = () => {
            const overflow = el.scrollWidth - el.clientWidth
            if (overflow <= 1) return setRun(null)
            const duration = Math.max(MIN_DURATION_SECONDS, overflow / PIXELS_PER_SECOND / MOVING_SHARE)
            const shift = -readingSign(el) * overflow
            setRun(prev => (prev?.shift === shift && prev.duration === duration ? prev : { shift, duration }))
        }
        measure()
        const observer = new ResizeObserver(measure)
        observer.observe(el)
        return () => observer.disconnect()
    }, [children])

    const scrolls = run !== null && !reducedMotion
    const style = scrolls ? ({ '--marquee-shift': `${run.shift}px`, '--marquee-duration': `${run.duration}s`, '--marquee-fade-side': run.shift < 0 ? 'to right' : 'to left' } as CSSProperties) : undefined

    return (
        <span ref={ref} className={cn('marquee-text block min-w-0 truncate', className)} data-marquee={scrolls ? '' : undefined} style={style} title={run && reducedMotion ? children : undefined}>
            <span className="marquee-text-run">{children}</span>
        </span>
    )
}
