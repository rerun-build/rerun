import type { ReactNode } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '../cn'
import { BorderBeam, type BorderBeamProps } from '../BorderBeam'
import { TextShimmer } from '../TextShimmer'

const badgeVariants = cva('badge-beam relative inline-flex items-center justify-center rounded-full font-normal whitespace-nowrap', {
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
    /** Color of the ring and the text. Default 'brand'. */
    tone?: BadgeTone
    /** Shape of the BorderBeam. Default 'ring'. */
    pattern?: BorderBeamProps['pattern']
    /** Spins the ring. Default false (static). */
    animated?: boolean
    /** Glow around the ring. Default true. */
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
 * Themed pill: BorderBeam ring + text tinted to the tone, with a soft, transparent or high-contrast
 * background for media. Turns the BorderBeam tones into sm/md/lg sizes. The animated shimmer (inherited
 * from ShinyText) is optional via `shimmer`.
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
            <BorderBeam pattern={pattern} tone={tone} glow={glow} animated={animated} />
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

export { badgeVariants }
