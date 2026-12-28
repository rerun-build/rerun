'use client'

import { motion } from 'motion/react'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

import { pointerStillOnIsland, SPRING, type IslandSize } from './island-model'

// The concave corners that pour the island into the top edge of the screen, like the notch itself.
const SHOULDER = 8

type NotchShellProps = {
    size: IslandSize
    hasNotch: boolean
    // Lifted off the screen by a shadow once it grew past the menu bar.
    raised: boolean
    label: string
    onHoverChange: (hovered: boolean) => void
    children: ReactNode
}

/**
 * The black shape fused to the notch: pure black whatever the theme, so it reads as the hardware
 * growing. Its size springs from one phase to the next; what it holds is clipped to it. The theme
 * inside is always the dark one.
 */
export function NotchShell({ size, hasNotch, raised, label, onHoverChange, children }: NotchShellProps) {
    const top = hasNotch ? 0 : size.radius
    return (
        <motion.div
            role="region"
            aria-label={label}
            data-island-shape
            initial={false}
            animate={{ width: size.width, height: size.height, borderTopLeftRadius: top, borderTopRightRadius: top, borderBottomLeftRadius: size.radius, borderBottomRightRadius: size.radius }}
            transition={SPRING}
            onPointerEnter={() => onHoverChange(true)}
            onPointerLeave={(event) => !pointerStillOnIsland(event) && onHoverChange(false)}
            className={cn('dark relative bg-black text-foreground transition-shadow duration-300', raised && 'shadow-[0_18px_48px_rgb(0_0_0/0.45)]', !hasNotch && 'mt-1.5 ring-1 ring-white/10')}
        >
            {hasNotch && (
                <>
                    <span aria-hidden style={{ width: SHOULDER, height: SHOULDER }} className="absolute top-0 right-full bg-[radial-gradient(circle_at_0_100%,transparent_7.5px,black_8px)]" />
                    <span aria-hidden style={{ width: SHOULDER, height: SHOULDER }} className="absolute top-0 left-full bg-[radial-gradient(circle_at_100%_100%,transparent_7.5px,black_8px)]" />
                </>
            )}
            <div className="absolute inset-0 overflow-hidden rounded-[inherit]">{children}</div>
        </motion.div>
    )
}
