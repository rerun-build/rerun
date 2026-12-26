import { useId } from 'react'

import { cn } from '../cn'

// Both ends melt into the surface, for a wave that stands alone as a rule.
const FADE_MASK = 'linear-gradient(90deg, transparent, black 18%, black 82%, transparent)'

export function WaveDivider({ label }: { label: string }) {
    return (
        <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
            <Wave className="flex-1" />
            <span className="shrink-0">{label}</span>
            <Wave className="flex-1" />
        </div>
    )
}

// The wavy rule, in `currentColor`: give it a text colour through `className`.
export function Wave({ className, fade = false }: { className?: string; fade?: boolean }) {
    const id = useId()
    const mask = fade ? { maskImage: FADE_MASK, WebkitMaskImage: FADE_MASK } : undefined
    return (
        <svg aria-hidden className={cn('h-1.5 min-w-0 text-muted-foreground/50', className)} style={mask}>
            <defs>
                <pattern id={id} width="12" height="6" patternUnits="userSpaceOnUse">
                    <path d="M0 3 Q3 0.5 6 3 T12 3" fill="none" stroke="currentColor" strokeWidth="1" />
                </pattern>
            </defs>
            <rect width="100%" height="6" fill={`url(#${id})`} />
        </svg>
    )
}
