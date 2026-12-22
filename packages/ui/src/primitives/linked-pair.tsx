import type { CSSProperties, ReactNode } from 'react'
import { cn } from '../cn'

const DOTS = 6
const STEP_SECONDS = 0.14

// A picture of the pair that cannot move (an email's head, captured once) shows the signal as a
// trail instead: each dot brighter in the direction its path carries, from the left.
const STILL_TRAIL = {
    forward: [0.15, 0.3, 0.5, 0.7, 0.85, 1],
    backward: [1, 0.85, 0.7, 0.5, 0.3, 0.15],
} as const

// Two tiles joined by two dotted paths, each lit one dot after the other: one carries what the left
// side sends in, the other what the right side sends back.
export function LinkedPair({ left, right, label, still, className }: { left: ReactNode; right: ReactNode; label: string; still?: boolean; className?: string }) {
    return (
        <div role="img" aria-label={label} className={cn('flex items-center justify-center gap-2.5', className)}>
            {left}
            <div className="flex w-16 flex-col gap-2.5">
                <DotPath direction="forward" still={still} />
                <DotPath direction="backward" still={still} />
            </div>
            {right}
        </div>
    )
}

function stillDot(light: number): CSSProperties {
    return {
        backgroundColor: `color-mix(in oklab, var(--foreground) ${Math.round(25 + light * 75)}%, transparent)`,
        boxShadow: light === 1 ? '0 0 6px color-mix(in oklab, var(--foreground) 60%, transparent)' : undefined,
    }
}

function DotPath({ direction, still }: { direction: 'forward' | 'backward'; still?: boolean }) {
    return (
        <div className="flex items-center justify-between">
            {Array.from({ length: DOTS }, (_, index) => {
                const step = direction === 'forward' ? index : DOTS - 1 - index
                const style = still
                    ? stillDot(STILL_TRAIL[direction][index])
                    : ({ animationDelay: `${step * STEP_SECONDS}s`, animationDuration: `${DOTS * STEP_SECONDS * 1.6}s` } as CSSProperties)
                return <span key={index} style={style} className={cn('size-1 rounded-full bg-muted-foreground/25', !still && 'animate-link-dot motion-reduce:animate-none')} />
            })}
        </div>
    )
}
