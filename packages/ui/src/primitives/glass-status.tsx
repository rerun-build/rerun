'use client'

import { GLASS_STATUS_DEFAULT_GLYPH, GLASS_STATUS_GLYPHS, GLASS_STATUS_PIXELS, glassStatusStrokeWidth, type GlassStatusGlyph, type GlassStatusSize, type GlassStatusTone } from '@rerun/contracts'
import { motion, useReducedMotion } from 'motion/react'
import type { CSSProperties } from 'react'

import { cn } from '../cn'
import { TRANSITION } from '../motion/tokens'

// Read on the theme variables rather than `--color-*`, which are frozen at `:root` and wrong inside a
// `.dark` island. `ink` is the glyph: the brand colour is too dark to read on its own tint in the dark
// theme, so it takes `brand-text` there, like every brand label.
const TONES: Record<GlassStatusTone, { color: string; ink: string }> = {
    success: { color: 'var(--success)', ink: 'var(--success)' },
    brand: { color: 'var(--brand)', ink: 'var(--brand-text)' },
    info: { color: 'var(--info)', ink: 'var(--info)' },
    warning: { color: 'var(--warning)', ink: 'var(--warning)' },
    attention: { color: 'var(--attention)', ink: 'var(--attention)' },
    destructive: { color: 'var(--destructive)', ink: 'var(--destructive)' },
    neutral: { color: 'var(--muted-foreground)', ink: 'var(--muted-foreground)' },
}

const TILE =
    'bg-(--glass)/10 ring-(--glass)/45 shadow-[inset_0_1px_0_rgb(255_255_255/0.6),0_1px_2px_rgb(0_0_0/0.08)] dark:bg-(--glass)/14 dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.12),0_1px_3px_rgb(0_0_0/0.4)]'

const DRAW = TRANSITION.slow

/**
 * The one way Rerun says how something went: a small glass tile, tinted by the status. Still by default;
 * `animated` fades the tile in and draws the glyph, for the moment a status changes under the person's
 * eyes, and a new `replayKey` plays it again.
 */
export function GlassStatus({
    tone = 'brand',
    glyph,
    size = 'sm',
    animated = false,
    replayKey,
    label,
    className,
}: {
    tone?: GlassStatusTone
    glyph?: GlassStatusGlyph
    size?: GlassStatusSize
    animated?: boolean
    replayKey?: number
    /** Read by screen readers when the tile is the only thing saying the status. */
    label?: string
    className?: string
}) {
    const reduceMotion = useReducedMotion()
    const play = animated && !reduceMotion
    const pixels = GLASS_STATUS_PIXELS[size]
    const { strokes, dots } = GLASS_STATUS_GLYPHS[glyph ?? GLASS_STATUS_DEFAULT_GLYPH[tone]]
    const colors = { '--glass': TONES[tone].color, '--glass-ink': TONES[tone].ink, width: pixels, height: pixels } as CSSProperties
    const strokeWidth = glassStatusStrokeWidth(pixels)

    return (
        <motion.span
            key={replayKey}
            role={label ? 'img' : undefined}
            aria-label={label}
            aria-hidden={label ? undefined : true}
            initial={play ? { opacity: 0, scale: 0.85 } : false}
            animate={{ opacity: 1, scale: 1 }}
            transition={TRANSITION.base}
            style={colors}
            className={cn('relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ring-1 backdrop-blur-sm ring-inset', TILE, className)}
        >
            <span className="pointer-events-none absolute inset-x-[16%] top-[5%] h-[42%] rounded-[50%] bg-white/55 blur-[0.6px] dark:bg-white/10" />
            <svg viewBox="0 0 16 16" className="relative size-[64%] text-(--glass-ink) drop-shadow-[0_0.5px_0.5px_rgb(0_0_0/0.15)]">
                {strokes.map(({ d }, index) => (
                    <motion.path
                        key={d}
                        d={d}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={strokeWidth}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        initial={play ? { pathLength: 0 } : false}
                        animate={{ pathLength: 1 }}
                        transition={{ ...DRAW, delay: 0.1 + index * 0.12 }}
                    />
                ))}
                {dots.map(([cx, cy], index) => (
                    <motion.circle
                        key={`${cx}-${cy}`}
                        cx={cx}
                        cy={cy}
                        r={strokeWidth * 0.62}
                        fill="currentColor"
                        initial={play ? { opacity: 0 } : false}
                        animate={{ opacity: 1 }}
                        transition={{ ...TRANSITION.fast, delay: 0.1 + (strokes.length + index) * 0.1 }}
                    />
                ))}
            </svg>
        </motion.span>
    )
}
