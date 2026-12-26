'use client'

import { CoworkerFace } from '@rerun/ui/inbox'
import type { BuddyAct } from '@rerun/ui/iso-grid'

import { cn } from '@/lib/utils'

const FACE_SIZE = 32

/** The coworker at the start of the line that says what it is doing, playing it. */
export function ChatFace({ agentId, act }: { agentId: string; act: BuddyAct }) {
    return (
        // What it holds stands past its own square, over this margin.
        <span className={cn('flex shrink-0', act !== 'rest' && 'me-3')}>
            {/* It cheers when its thread says the run ended on an answer, never because a run stopped. */}
            <CoworkerFace agentId={agentId} size={FACE_SIZE} alive act={act} cheers="asked" />
        </span>
    )
}
