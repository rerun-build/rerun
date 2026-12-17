'use client'

import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'

import { MOTION, type MotionPresetName } from './presets'

// An element that comes in, and leaves when `show` turns false. `initial={false}` keeps what is
// already on screen at the first paint still: only what changes afterwards moves.
export function Appear({
    preset = 'rise',
    show = true,
    initial = true,
    delay = 0,
    className,
    children,
}: {
    preset?: MotionPresetName
    show?: boolean
    initial?: boolean
    delay?: number
    className?: string
    children: ReactNode
}) {
    const { transition, ...states } = MOTION[preset]
    return (
        <AnimatePresence initial={initial}>
            {show && (
                <motion.div {...states} transition={{ ...transition, delay }} className={className} style={preset === 'collapse' || preset === 'widen' ? { overflow: 'hidden' } : undefined}>
                    {children}
                </motion.div>
            )}
        </AnimatePresence>
    )
}
