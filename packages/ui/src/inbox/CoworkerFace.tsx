'use client'

import { agentKindOfEngineId, agentKindPolicy } from '@rerun/contracts'
import type { ReactNode } from 'react'

import { Orb } from '../foreman/Orb'
import { AgentBuddy } from '../iso-grid/components/buddy/AgentBuddy'
import { buddyMoodOfAct, type BuddyAct, type BuddyCheers } from '../iso-grid/components/buddy/buddy-acting'
import type { BuddyMood } from '../iso-grid/components/buddy/buddy-look'
import { FrontBuddy } from '../iso-grid/components/buddy/FrontBuddy'
import { useCoworkerPortraits } from './coworker-portraits'

type CoworkerFaceProps = {
    agentId: string
    size: number
    mood?: BuddyMood
    // Its gaze wanders and it blinks, each face on a beat of its own.
    alive?: boolean
    // What it is seen doing.
    act?: BuddyAct
    // What sets the beat it moves on, when several faces of the same coworker are on screen.
    beat?: string
    // What makes it seen finishing (FrontBuddy).
    cheers?: BuddyCheers
    // Sits on its bottom start corner.
    badge?: ReactNode
}

// A coworker's one face, the same in its list, its chat, its card and the updates it sends: its block
// turned to face you, framed on itself, in its own colour and material. The Chief of Staff, whom the apps call
// `foreman`, is its orb; in a white label workspace a coworker wears its picture.
export function CoworkerFace({ agentId, size, mood = 'idle', alive = false, act, beat, cheers, badge }: CoworkerFaceProps) {
    const whiteLabel = useCoworkerPortraits() !== null
    const buddy = agentKindPolicy(agentKindOfEngineId(agentId)).look === 'buddy'
    if (buddy && whiteLabel) return <AgentBuddy agentId={agentId} mood={act ? buddyMoodOfAct(act) : mood} size={size} animated={alive} badge={badge} />
    return (
        <span className="relative flex shrink-0" style={{ width: size, height: size }}>
            {buddy ? <FrontBuddy agentId={agentId} mood={mood} size={size} framing="block" alive={alive} act={act} beat={beat} cheers={cheers} /> : <Orb size={size} paused facing="right" />}
            {badge && <span className="absolute -bottom-1 -start-1 flex">{badge}</span>}
        </span>
    )
}
