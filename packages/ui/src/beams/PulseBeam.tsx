'use client'

import { mixHex } from '@rerun/contracts'
import { motion } from 'motion/react'

const HEAD_LEN = 4
const MAX_LEN = 36
const STEPS = 16

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

const TAIL_COLOR = '#4028d9'
const HEAD_COLOR = '#f5ecff'

// Comet as a continuous gradient: each layer is the same pulse offset to align the head, the length
// growing towards the tail. By finely interpolating colour/opacity/thickness over many steps, the bright
// head melts into a dark trail without visible bands. t = 0 → tail, t = 1 → head.
const TRAIL = Array.from({ length: STEPS }, (_, i) => {
    const t = i / (STEPS - 1)
    return {
        len: lerp(MAX_LEN, HEAD_LEN, t),
        color: mixHex(TAIL_COLOR, HEAD_COLOR, t),
        opacity: lerp(0.05, 0.95, t),
        width: lerp(3, 1, t),
    }
})

// The head travels from P_START (before the node, off-path) to P_END (beyond the centre, off-path). At
// rest, before the initial delay and during pauses, the comet is thus entirely off the path, so
// invisible: no more frozen purple stub at start. strokeDashoffset = len - p aligns the heads.
const P_START = -8
const P_END = 138

// A beam looping over `d`. `pathLength={100}` normalises each path, so dash lengths and positions are
// percentages whatever the real length.
export function PulseBeam({ d, dur, delay, gap }: { d: string; dur: number; delay: number; gap: number }) {
    const transition = { duration: dur, ease: 'linear' as const, repeat: Infinity, repeatDelay: gap, delay }
    return (
        <>
            {TRAIL.map((t, i) => (
                <motion.path
                    key={i}
                    d={d}
                    pathLength={100}
                    fill="none"
                    stroke={t.color}
                    strokeOpacity={t.opacity}
                    strokeWidth={t.width}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={`${t.len} 1000`}
                    initial={{ strokeDashoffset: t.len - P_START }}
                    animate={{ strokeDashoffset: t.len - P_END }}
                    transition={transition}
                />
            ))}
        </>
    )
}
