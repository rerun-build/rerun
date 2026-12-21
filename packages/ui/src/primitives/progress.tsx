'use client'

import { motion } from 'motion/react'

import { cn } from '../cn'
import { FILL } from '../motion'
import { Stripes } from './stripes'
import type { CSSProperties } from 'react'
import { useKitTranslations } from '../locale'

type ProgressProps = {
    value?: number | null
    size?: 'xs' | 'sm' | 'md'
    tone?: 'brand' | 'warning' | 'destructive'
    label?: string
    className?: string
}

const HEIGHTS = { xs: 'h-0.5', sm: 'h-1', md: 'h-1.5' } as const
const ACCENTS = { brand: 'var(--color-brand)', warning: 'var(--warning)', destructive: 'var(--destructive)' } as const

export function Progress({ value, size = 'xs', tone = 'brand', label, className }: ProgressProps) {
    const t = useKitTranslations()
    const determinate = typeof value === 'number'
    const percent = determinate ? Math.min(100, Math.max(0, value)) : 0
    const accent = ACCENTS[tone]
    const fill: CSSProperties = { backgroundImage: `linear-gradient(90deg, color-mix(in oklab, ${accent}, white var(--progress-highlight)), ${accent})` }
    // The house stripes, laid on the fill and fading out to the right: the tail of the bar is
    // textured, the head stays a solid colour, which makes the bar look like it solidifies.
    // No default pattern: at 6 px tall it gives only a handful of blocks, so it has to be tightened.
    const stripes = <Stripes fade="right" color="var(--progress-stripe-ink)" band={7} period={15} />

    return (
        <div
            role="progressbar"
            aria-label={label ?? t('primitives.uploadProgress')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={determinate ? Math.round(percent) : undefined}
            // The track is a tint of the text color rather than `bg-muted`: these bars sit inside
            // composer chips and trays that are themselves `bg-muted`, where a muted track vanishes.
            className={cn('relative w-full overflow-hidden rounded-full bg-muted-foreground/25', HEIGHTS[size], className)}
        >
            {determinate ? (
                <motion.div {...FILL} animate={{ width: `${percent}%` }} className="progress-fill relative h-full overflow-hidden rounded-full" style={fill}>
                    {stripes}
                </motion.div>
            ) : (
                <div className="progress-fill progress-indeterminate absolute inset-y-0 w-2/5 overflow-hidden rounded-full" style={fill}>
                    {stripes}
                </div>
            )}
        </div>
    )
}
