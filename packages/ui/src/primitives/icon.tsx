import { beamAngle } from '@rerun/contracts'
import { cva, type VariantProps } from 'class-variance-authority'
import * as React from 'react'
import { brandIconFilter } from '../brand-icon'
import { BorderBeam, type BorderBeamProps } from '../BorderBeam'
import { cn } from '../cn'

const iconVariants = cva(
    'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-primary/5 text-foreground',
    {
        variants: {
            size: {
                xs: "size-5 rounded-md [&_svg:not([class*='size-'])]:size-2.5",
                sm: "size-8 [&_svg:not([class*='size-'])]:size-3.5",
                md: "size-10 [&_svg:not([class*='size-'])]:size-[1.125rem]",
                lg: "size-12 [&_svg:not([class*='size-'])]:size-[1.375rem]",
                xl: "size-16 [&_svg:not([class*='size-'])]:size-[1.875rem]",
                // The cell holding the icon already carries border and background (connector wall): the box clears
                // itself and just fills, the glyph follows in percent.
                fill: "size-full rounded-none bg-transparent [&_svg:not([class*='size-'])]:size-[38%]",
            },
        },
        defaultVariants: { size: 'md' },
    },
)

// Size of the glyph/image, aligned on the cva's SVG variants above (a brand <img> does not inherit the
// `[&_svg…]` selector, so it is sized explicitly).
const GLYPH_SIZE: Record<NonNullable<VariantProps<typeof iconVariants>['size']>, string> = {
    xs: 'size-2.5',
    sm: 'size-3.5',
    md: 'size-[1.125rem]',
    lg: 'size-[1.375rem]',
    xl: 'size-[1.875rem]',
    fill: 'size-[38%]',
}

// Either a Lucide icon or a brand image (logo), mutually exclusive. Source colours stay intact; only an
// asset marked `tone=dark` is whitened on a dark surface, and an asset marked `tone=light` blackened on a
// light surface.
// Accepts any component taking a className (Lucide icons or plain glyphs).
type IconGlyph = { icon: React.ComponentType<{ className?: string }>; src?: never } | { src: string; icon?: never }

type IconProps = React.ComponentProps<'span'> &
    VariantProps<typeof iconVariants> &
    IconGlyph & {
        // The box's border is a static BorderBeam: its colour goes through this tone, not a `border-*` class
        // (the beam is an overlay, it has no CSS border).
        tone?: BorderBeamProps['tone']
        // An off-screen logo grid (connector wall) must be able to defer its images: otherwise every <img> goes
        // eager and fights with the top-of-page visual.
        loading?: 'eager' | 'lazy'
        // `className` dresses the box: an animation put on it spins the whole box, border included.
        // What moves (a spinner) is declared here.
        glyphClassName?: string
    }

function Icon({ size = 'md', tone = 'neutral', className, glyphClassName, loading, ...props }: IconProps) {
    const { icon: Glyph, src, ...rest } = props as { icon?: React.ComponentType<{ className?: string }>; src?: string } & React.ComponentProps<'span'>
    const id = React.useId()
    return (
        <span data-slot="icon" data-size={size} className={cn(iconVariants({ size }), className)} {...rest}>
            {size !== 'fill' && <BorderBeam tone={tone} animated={false} angle={beamAngle(id)} />}
            {/* light effect: soft centred highlight */}
            <span
                aria-hidden
                className="pointer-events-none absolute inset-0"
                style={{
                    background:
                        'radial-gradient(circle at 50% 50%, rgb(var(--icon-glint) / var(--icon-glint-core)), rgb(var(--icon-glint) / var(--icon-glint-halo)) 45%, transparent 70%)',
                }}
            />
            {src ? (
                // Brand logo: native colours, centred, undistorted. The adaptive filter is only applied to a logo that is
                // too dark or too light, and inherits the theme of the nearest surface.
                <img
                    src={src}
                    alt=""
                    aria-hidden
                    loading={loading}
                    decoding={loading === 'lazy' ? 'async' : undefined}
                    className={cn('relative z-10 object-contain', GLYPH_SIZE[size ?? 'md'], glyphClassName)}
                    style={{ filter: brandIconFilter(src) }}
                />
            ) : (
                Glyph && <Glyph className={cn('relative z-10', glyphClassName)} />
            )}
        </span>
    )
}

export { Icon, iconVariants }
