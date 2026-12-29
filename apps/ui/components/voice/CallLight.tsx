'use client'

import { BorderBeam, type BorderBeamProps } from '@rerun/ui'

import type { CallPhase } from './call-parts'

// The light of the phone's call, on the outline of the bar: the colour of the moment runs around it
// and swells with the voice. One beam per colour, turning together, so a new moment fades in over the
// last instead of jumping.
const TONES: { tone: NonNullable<BorderBeamProps['tone']>; phases: readonly CallPhase[] }[] = [
    { tone: 'cyan', phases: ['ringing'] },
    { tone: 'brand', phases: ['listening', 'speaking'] },
    { tone: 'orange', phases: ['thinking'] },
]
const TURN_SECONDS = 6

export function CallLight({ phase, level }: { phase: CallPhase; level: number }) {
    return (
        <>
            {TONES.map(({ tone, phases }) => (
                <BorderBeam key={tone} animated glow pattern="arcs" tone={tone} width={1.5} outset={1} duration={TURN_SECONDS} className="transition-opacity duration-(--motion-fast) ease-standard motion-reduce:[animation-play-state:paused]" style={{ opacity: phases.includes(phase) ? 0.45 + level * 0.55 : 0 }} />
            ))}
        </>
    )
}
