import type { CoworkerAct } from '@rerun/contracts'

import { FrontBuddy } from '@/components/buddy/FrontBuddy'
import { ForemanOrb } from '@/components/orb/ForemanOrb'
import { moodOf } from '@/components/ui/CoworkerAvatar'
import type { Coworker } from '@/types/coworker'

// Framed on its block, the face fills its square: a little smaller than the slot, it keeps the weight
// of the three-quarter buddy it replaces.
const FACE_SHARE = 0.92

// A coworker's one face, as on the web, in its row, its chat, its card and Needs you: its block turned
// to face you, in its own colour and material, only its eyes saying what it is doing. The Chief of
// Staff, whom the apps call `foreman`, is its orb. `act`: what it plays, in place of its status. `phase`: how
// far it is into each of its movements, 0 to 1, for several faces on a screen.
export function CoworkerFace({ coworker, size, animated = true, act, phase }: { coworker: Pick<Coworker, 'id' | 'kind' | 'status'>; size: number; animated?: boolean; act?: CoworkerAct; phase?: number }) {
    if (coworker.kind === 'foreman') return <ForemanOrb size={size * 0.86} state={coworker.status === 'working' ? 'thinking' : 'idle'} facing="right" animated={animated} phase={phase} style={{ margin: size * 0.07 }} />
    const face = Math.round(size * FACE_SHARE)
    return <FrontBuddy agentId={coworker.id} size={face} mood={moodOf(coworker.status)} animated={animated} act={act} phase={phase} style={{ margin: (size - face) / 2 }} />
}
