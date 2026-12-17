import type { ReactNode } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '../cn'
import { BorderBeam, type BorderBeamProps } from '../BorderBeam'
import { TextShimmer } from '../TextShimmer'

const badgeVariants = cva('badge-beam relative inline-flex items-center justify-center rounded-full font-medium whitespace-nowrap shadow-(--badge-relief)', {
    variants: {
        size: {
            xs: 'gap-1 px-2 py-0.5 text-[10px]',
            sm: 'gap-1 px-2.5 py-1 text-xs',
            md: 'gap-1.5 px-3.5 py-1.5 text-sm',
            lg: 'gap-2 px-4 py-2 text-base',
        },
        fill: {
            soft: 'bg-[var(--badge-soft)]',
            outline: 'bg-transparent',
            media: 'bg-black/60 [--badge-fg:#fff]! backdrop-blur-sm',
        },
    },
    defaultVariants: { size: 'md', fill: 'soft' },
})

export type BadgeTone = NonNullable<BorderBeamProps['tone']>

export interface BadgeProps extends VariantProps<typeof badgeVariants> {
    children: ReactNode
    /** Hue of the ring, the fill and the text, read from the theme. Default 'brand'. */
    tone?: BadgeTone
    /** Shape of the spinning ring (animated only). Default 'ring'. */
    pattern?: BorderBeamProps['pattern']
    /** Swaps the static ring for a spinning BorderBeam, for a state still running. Default false. */
    animated?: boolean
    /** Glow around the spinning ring (animated only). Default true. */
    glow?: boolean
    /** Applies the TextShimmer sweep to the text (string children only). Default false. */
    shimmer?: boolean
    /** Width of the shimmer trough in px (shimmer only). Default 16. */
    spread?: number
    /** Content rendered before the text, outside the shimmer (facepile, icon...). */
    leading?: ReactNode
    /** Content rendered after the text, outside the shimmer (arrow, counter...). */
    trailing?: ReactNode
    className?: string
}

/**
 * Status pill: a ring that fades from the top down and a text in the tone's hue, over a light tint, a
 * transparent fill or a dark plate for media. `animated` spins a BorderBeam instead, `shimmer` sweeps
 * the text.
 */
export function Badge({
    children,
    tone = 'brand',
    pattern = 'ring',
    animated = false,
    glow = true,
    shimmer = false,
    spread = 16,
    leading,
    trailing,
    size,
    fill,
    className,
}: BadgeProps) {
    return (
        <span className={cn(badgeVariants({ size, fill }), `badge-beam--${tone}`, className)}>
            {animated ? <BorderBeam pattern={pattern} tone={tone} glow={glow} animated /> : <span aria-hidden className="border-beam badge-fade-ring" />}
            {leading}
            {shimmer && typeof children === 'string' ? (
                <TextShimmer spread={spread} duration={5}>
                    {children}
                </TextShimmer>
            ) : (
                children
            )}
            {trailing}
        </span>
    )
}
