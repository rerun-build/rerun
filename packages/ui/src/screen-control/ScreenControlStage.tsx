'use client'

import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'
import { BorderBeam } from '../BorderBeam'
import { cn } from '../cn'
import { CursorMark } from '../cursors/CursorMark'
import { AgentBuddy } from '../iso-grid/components/buddy/AgentBuddy'
import { MOTION, SPRING, TRANSITION, usePrefersReducedMotion } from '../motion'
import type { ScreenControlBox, ScreenControlCoworker, ScreenControlMode, ScreenControlPhase } from './types'

type ScreenControlStageProps = {
    mode: ScreenControlMode
    phase: ScreenControlPhase
    coworker: ScreenControlCoworker
    // The driven window, in the stage's own pixels.
    window: ScreenControlBox
    // False while the person's own windows cover it: nothing is drawn over their work then.
    windowVisible: boolean
    cursor: { x: number; y: number } | null
    hint?: ReactNode
    className?: string
}

// The layer over the whole screen that lets every click through: the edges of the screen glow, so
// the person sees at a glance that a coworker drives this computer (RER-1557). The notch with Stop
// is a separate window (ScreenControlBanner).
export function ScreenControlStage({ mode, phase, coworker, window: box, windowVisible, cursor, hint, className }: ScreenControlStageProps) {
    const still = usePrefersReducedMotion()
    const driving = phase === 'driving'
    const onWindow = driving && windowVisible

    return (
        <div data-mode={mode} data-still={still || undefined} className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}>
            <AnimatePresence>
                {driving && (
                    <motion.div key="glow" {...MOTION.fade} className="screen-glow">
                        <span className="screen-glow-flow" />
                    </motion.div>
                )}
                {onWindow && (
                    <motion.div key="window" {...MOTION.fade} className="absolute rounded-[10px]" style={box}>
                        <BorderBeam animated pattern="arcs" tone="brand" glow width={1.5} duration={6} />
                    </motion.div>
                )}
                {onWindow && cursor && (
                    <motion.div
                        key="cursor"
                        className="absolute top-0 left-0"
                        initial={{ opacity: 0, x: cursor.x, y: cursor.y }}
                        animate={{ opacity: 1, x: cursor.x, y: cursor.y }}
                        exit={MOTION.fade.exit}
                        transition={{ ...SPRING.soft, opacity: TRANSITION.base }}
                    >
                        <CursorMark name={coworker.name} color="var(--brand)" avatar={<AgentBuddy agentId={coworker.id} size={16} animated={false} facing="right" />} />
                    </motion.div>
                )}
                {driving && hint && (
                    <motion.p key="hint" {...MOTION.rise} className="absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-zinc-900/80 px-3 py-1.5 text-xs whitespace-nowrap text-white/80 backdrop-blur">
                        {hint}
                    </motion.p>
                )}
            </AnimatePresence>
        </div>
    )
}
