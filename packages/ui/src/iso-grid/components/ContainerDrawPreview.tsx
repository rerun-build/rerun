'use client'

import { memo, useMemo } from 'react'
import { containerDiamond } from '../iso'

type ContainerDrawPreviewProps = {
    start: { col: number; row: number }
    end: { col: number; row: number }
    worldOffset: { left: number; top: number }
    color: string
    // Scrolling outline, like the onboarding ghost block: "slot waiting". Reserved for the ghost of an
    // add through "+": during a hand-drawn trace, the pointer already carries the motion.
    animated?: boolean
}

export const ContainerDrawPreview = memo(function ContainerDrawPreview({ start, end, worldOffset, color, animated }: ContainerDrawPreviewProps) {
    const { path, bounds } = useMemo(
        () => containerDiamond({ col_start: start.col, row_start: start.row, col_end: end.col, row_end: end.row }, worldOffset),
        [start.col, start.row, end.col, end.row, worldOffset]
    )

    // Same treatment as a container's diamond: the data's "neutral" white would disappear on a light
    // background, so it is replaced with the theme's ink.
    const isNeutral = color.toLowerCase() === '#ffffff' || color.toLowerCase() === '#fff'

    if (bounds.width === 0 && bounds.height === 0) return null

    return (
        <svg
            className="absolute pointer-events-none"
            style={{
                left: bounds.left,
                top: bounds.top,
                width: bounds.width,
                height: bounds.height,
                zIndex: 99998,
                overflow: 'visible',
            }}
            viewBox={`0 0 ${bounds.width} ${bounds.height}`}
        >
            <path
                className={animated ? 'iso-draw-preview-dash' : undefined}
                d={path}
                fill={isNeutral ? 'rgb(var(--iso-glint) / 0.06)' : color + '20'}
                stroke={isNeutral ? 'var(--iso-outline-hot)' : color}
                strokeWidth={2}
                // 6 + 5: one period of the `iso-placeholder-dash` scroll, which runs to -22.
                strokeDasharray="6 5"
                strokeOpacity={0.8}
            />
        </svg>
    )
})
