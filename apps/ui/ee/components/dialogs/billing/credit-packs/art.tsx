'use client'

import { MARK_PATH } from '@rerun/ui/logo'
import { usePrefersReducedMotion } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useId } from 'react'

import type { PackColors } from './shared'

// A glass token with the Buddy carved in it, floating: the hero of a pack tile.
export function BuddyToken({ colors, className }: { colors: PackColors; className?: string }) {
    const id = useId().replace(/:/g, '')
    const still = usePrefersReducedMotion()
    return (
        <motion.svg
            viewBox="0 0 120 120"
            className={className}
            aria-hidden
            initial={{ rotate: -8 }}
            animate={still ? { y: 0, rotate: -8 } : { y: [0, -4, 0], rotate: [-8, -5, -8] }}
            transition={still ? { duration: 0 } : { duration: 4, repeat: Infinity, ease: 'easeInOut' }}
        >
            <defs>
                <linearGradient id={`${id}-glass`} x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#ffffff" stopOpacity={0.95} />
                    <stop offset="55%" stopColor={colors.light} stopOpacity={0.9} />
                    <stop offset="100%" stopColor={colors.base} stopOpacity={0.85} />
                </linearGradient>
                <linearGradient id={`${id}-shine`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ffffff" stopOpacity={0.9} />
                    <stop offset="100%" stopColor="#ffffff" stopOpacity={0} />
                </linearGradient>
                <filter id={`${id}-shadow`} x="-30%" y="-30%" width="160%" height="160%">
                    <feDropShadow dx="0" dy="8" stdDeviation="7" floodColor={colors.deep} floodOpacity={0.55} />
                </filter>
            </defs>
            <g filter={`url(#${id}-shadow)`}>
                <rect x="14" y="14" width="92" height="92" rx="24" fill={`url(#${id}-glass)`} stroke="rgb(255 255 255 / 0.85)" strokeWidth="1.5" />
            </g>
            <path d={MARK_PATH} transform="translate(60 61) scale(0.13) translate(-256 -256)" fill={colors.deep} fillOpacity={0.9} fillRule="evenodd" />
            <path d="M26 30 Q60 18 94 30 L94 44 Q60 34 26 46 Z" fill={`url(#${id}-shine)`} opacity={0.55} />
        </motion.svg>
    )
}
