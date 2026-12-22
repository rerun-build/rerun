'use client'

import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'
import { SquareIcon } from '../icons'
import { AgentBuddy } from '../iso-grid/components/buddy/AgentBuddy'
import { MOTION } from '../motion'
import { Button, GlassStatus } from '../primitives'
import type { ScreenControlCoworker, ScreenControlNotch, ScreenControlPhase } from './types'

// The radius of `rounded-b-[22px]`: the banner stays wider than the notch by its two corners.
const CORNER = 22

type ScreenControlBannerProps = {
    phase: ScreenControlPhase
    coworker: ScreenControlCoworker
    label: ReactNode
    stopLabel: string
    onStop: () => void
    // The camera notch of a MacBook's screen: the banner grows out of it, its content below the camera.
    notch?: ScreenControlNotch | null
}

// The only part of screen control that takes clicks: who is driving, and Stop, in a notch hanging
// from the top edge of the screen, in the glow.
export function ScreenControlBanner({ phase, coworker, label, stopLabel, onStop, notch }: ScreenControlBannerProps) {
    const driving = phase === 'driving'
    const aroundNotch = notch ? { paddingTop: notch.height + 4, minWidth: notch.width + 2 * CORNER } : undefined

    return (
        <AnimatePresence mode="wait">
            <motion.div
                key={driving ? 'driving' : 'ended'}
                {...MOTION.drop}
                style={aroundNotch}
                className="relative flex max-w-full items-center justify-center gap-2 rounded-b-[22px] bg-black px-2 pt-1 pb-1.5 text-sm whitespace-nowrap text-white shadow-xl"
            >
                {driving ? (
                    <>
                        <AgentBuddy agentId={coworker.id} size={22} animated facing="right" />
                        <span className="min-w-0 truncate">{label}</span>
                        <Button size="xs" variant="secondary" className="pointer-events-auto h-7 rounded-full" onClick={onStop}>
                            <SquareIcon className="size-3" />
                            {stopLabel}
                        </Button>
                    </>
                ) : (
                    <>
                        <span className="dark contents">
                            <GlassStatus size="md" />
                        </span>
                        <span className="min-w-0 truncate">{label}</span>
                    </>
                )}
            </motion.div>
        </AnimatePresence>
    )
}
