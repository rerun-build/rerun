'use client'

import { COWORKER_TOOL_BOX, COWORKER_TOOL_RING, COWORKER_TOOLS, isToolGesture, type CoworkerToolLayer } from '@rerun/contracts'
import { AnimatePresence, motion } from 'motion/react'

import { cn } from '../../../cn'
import { MOTION } from '../../../motion'
import type { BuddyAct } from './buddy-acting'

const share = (value: number) => `${(value * 100).toFixed(1)}%`

function Layer({ layer }: { layer: CoworkerToolLayer }) {
    const [x, y] = layer.origin
    return (
        <svg viewBox={`0 0 ${COWORKER_TOOL_BOX} ${COWORKER_TOOL_BOX}`} className={`buddy-tool-${layer.id} absolute inset-0 size-full overflow-visible`} style={{ transformOrigin: `${share(x / COWORKER_TOOL_BOX)} ${share(y / COWORKER_TOOL_BOX)}` }} strokeLinecap="round" strokeLinejoin="round" fill="none">
            {layer.shapes.map((shape, index) => shape.ringed && <path key={`ring-${index}`} d={shape.d} stroke={COWORKER_TOOL_RING.color} strokeWidth={(shape.width ?? 0) + COWORKER_TOOL_RING.width} />)}
            {layer.shapes.map((shape, index) => (
                <path key={`shape-${index}`} d={shape.d} fill={shape.fill} stroke={shape.stroke} strokeWidth={shape.width} />
            ))}
        </svg>
    )
}

// What the coworker does its work with, standing in front of it: the next one comes in as the last leaves.
export function BuddyTool({ act }: { act: BuddyAct }) {
    const tool = isToolGesture(act) ? COWORKER_TOOLS[act] : null
    return (
        <AnimatePresence initial={false}>
            {tool && (
                <motion.span key={act} {...MOTION.pop} className="pointer-events-none absolute" style={{ width: share(tool.side), height: share(tool.side), insetInlineStart: share(tool.at[0]), top: share(tool.at[1]) }}>
                    <span className={cn('absolute inset-0', act !== 'running' && 'rtl:-scale-x-100')}>
                        {tool.layers.map(layer => (
                            <Layer key={layer.id} layer={layer} />
                        ))}
                    </span>
                </motion.span>
            )}
        </AnimatePresence>
    )
}
