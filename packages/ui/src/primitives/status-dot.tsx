import { useId, type ComponentProps } from 'react'

import { cn } from '../cn'

const TONES = {
    success: 'bg-success',
    warning: 'bg-warning',
    attention: 'bg-attention',
    destructive: 'bg-destructive',
    brand: 'bg-brand',
    muted: 'bg-muted-foreground/40',
} as const

export type StatusDotTone = keyof typeof TONES

// Tailwind's `animate-ping` lasts one second.
const PING_SECONDS = 1
const GOLDEN = 0.618034

// A fraction of the ping read from the dot's own id, the same on the server and in the browser: the
// live dots of a list ring each on its own beat instead of in unison.
function pingPhase(id: string): number {
    let hash = 0
    for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0
    return (Math.abs(hash) * GOLDEN) % 1
}

// Where something stands, in a dot. `pulse` rings it while it works. With a label the dot is an image
// a screen reader names, without one it is decoration.
export function StatusDot({ tone, pulse = false, label, className, ...props }: ComponentProps<'span'> & { tone: StatusDotTone; pulse?: boolean; label?: string }) {
    const id = useId()
    return (
        <span role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} className={cn('relative flex size-2 shrink-0', className)} {...props}>
            {pulse && <span style={{ animationDelay: `-${(pingPhase(id) * PING_SECONDS).toFixed(3)}s` }} className={cn('absolute inset-0 animate-ping rounded-full opacity-70 motion-reduce:animate-none', TONES[tone])} />}
            <span className={cn('relative size-2 rounded-full', TONES[tone])} />
        </span>
    )
}
