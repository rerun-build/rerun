'use client'

import { GLASS_STATUS_PIXELS, type GlassStatusSize } from '@rerun/contracts'
import { AnimatePresence, motion } from 'motion/react'
import { useRef, type CSSProperties, type ReactNode } from 'react'

import { HandIcon, TriangleAlertIcon } from '../../../icons'
import { MOTION } from '../../../motion'
import { GlassStatus } from '../../../primitives/glass-status'
import { useBuddyBlinks } from '../../hooks/useBuddyBlinks'
import { hashUnit } from '../../iso'
import { buddyActDelay, useActAttribute, type BuddyAct } from './buddy-acting'
import { BuddyTool } from './BuddyTool'

function Dots() {
    return (
        <span className="flex items-center gap-[12%]" style={{ width: '62%' }}>
            {[0, 1, 2].map(i => (
                <span key={i} className="buddy-act-dot aspect-square flex-1 rounded-full bg-current" style={{ '--dot': i } as CSSProperties} />
            ))}
        </span>
    )
}

// Keyed, so the next thing it takes in hand comes in while the last one leaves.
function heldIn(act: BuddyAct): { key: string; node: ReactNode } | null {
    switch (act) {
        case 'thinking':
        case 'working':
            return { key: 'busy', node: <Dots /> }
        case 'waiting':
            return { key: 'waiting', node: <HandIcon className="buddy-act-hand size-[66%]" /> }
        case 'error':
            return { key: 'error', node: <TriangleAlertIcon className="size-[62%]" /> }
        default:
            return null
    }
}

function finishedSize(size: number): GlassStatusSize {
    if (size >= GLASS_STATUS_PIXELS.lg) return 'lg'
    if (size >= GLASS_STATUS_PIXELS.md) return 'md'
    return 'sm'
}

export function BuddyProp({ act, size, style }: { act: BuddyAct; size: number; style?: CSSProperties }) {
    const held = heldIn(act)
    return (
        <span aria-hidden data-buddy-part="" className="buddy-act-held pointer-events-none absolute flex items-center justify-center" style={{ width: size, height: size, ...style }}>
            <AnimatePresence initial={false}>
                {held && (
                    <motion.span key={held.key} {...MOTION.drop} className="absolute inset-0 flex items-center justify-center rounded-full bg-card text-foreground shadow-sm ring-1 ring-border">
                        {held.node}
                    </motion.span>
                )}
                {act === 'done' && (
                    <motion.span key="done" {...MOTION.drop} className="absolute inset-0 flex items-center justify-center">
                        <GlassStatus size={finishedSize(size)} animated />
                    </motion.span>
                )}
            </AnimatePresence>
        </span>
    )
}

type BuddyStageProps = {
    agentId: string
    size: number
    act: BuddyAct
    // What sets the beat it moves on: its own id, unless several of the same coworker are on screen.
    beat?: string
    shut: boolean
    // Where the block stands in the square, as shares of it.
    ground: { y: number; width: number }
    block: ReactNode
    face: ReactNode
}

const PROP_SHARE = 0.5
const PROP_MIN = 15

// The buddy facing you, cut in the layers that move apart: its shadow, its block and its face. Each is an
// HTML layer moved by a transform, so a material is painted once however long the coworker works.
export function BuddyStage({ agentId, beat = agentId, size, act, shut, ground, block, face }: BuddyStageProps) {
    const ref = useRef<HTMLSpanElement>(null)
    useBuddyBlinks()
    useActAttribute(ref, act)
    const propSize = Math.max(PROP_MIN, Math.round(size * PROP_SHARE))
    return (
        <span
            ref={ref}
            aria-hidden
            data-buddy-alive=""
            data-buddy-lids={shut ? 'shut' : undefined}
            className="buddy-stage relative inline-block shrink-0"
            style={
                {
                    width: size,
                    height: size,
                    '--iso-buddy-body': 'var(--iso-buddy-mascot-body)',
                    '--buddy-delay': `${(-hashUnit(beat, 7) * 7.3).toFixed(2)}s`,
                    '--buddy-blink-delay': `${(-hashUnit(beat, 9) * 4.6).toFixed(2)}s`,
                    '--buddy-act-delay': buddyActDelay(beat),
                } as CSSProperties
            }
        >
            <span
                data-buddy-part=""
                className="buddy-act-shadow absolute rounded-[50%]"
                style={{ left: `${(50 - ground.width * 48).toFixed(1)}%`, width: `${(ground.width * 96).toFixed(1)}%`, top: `${(ground.y * 100 - 5).toFixed(1)}%`, height: '13%' }}
            />
            <span data-buddy-part="" className="buddy-act-figure absolute inset-0" style={{ transformOrigin: `50% ${(ground.y * 100).toFixed(1)}%` }}>
                {block}
                <span data-buddy-part="" className="buddy-act-gaze absolute inset-0">
                    {face}
                </span>
            </span>
            <BuddyTool act={act} />
            <BuddyProp act={act} size={propSize} style={{ top: -propSize * 0.42, insetInlineEnd: -propSize * 0.42 }} />
        </span>
    )
}
