'use client'

import type { CSSProperties, ReactNode } from 'react'

import { cn } from '../cn'

// Seconds a row takes to go once around: two rows side by side take two speeds, never one.
export const MARQUEE_SPEED = { slow: 48, base: 34 } as const

// A row that scrolls on its own, round and round, for a shelf of logos that is alive rather than
// decorative. It stops under the pointer, so whatever is in it can be clicked, and stands still with
// less motion (`.marquee-loop` in styles.css). The second copy only closes the loop: it is inert.
export function Marquee({ reverse = false, speed = 'base', className, children }: { reverse?: boolean; speed?: keyof typeof MARQUEE_SPEED; className?: string; children: ReactNode }) {
    return (
        <div className={cn('marquee-loop flex w-full overflow-hidden', className)} data-reverse={reverse || undefined} style={{ '--marquee-loop-duration': `${MARQUEE_SPEED[speed]}s` } as CSSProperties}>
            <div className="marquee-loop-track flex shrink-0 items-center">{children}</div>
            <div className="marquee-loop-track flex shrink-0 items-center" aria-hidden inert>
                {children}
            </div>
        </div>
    )
}
