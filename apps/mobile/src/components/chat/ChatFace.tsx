import type { CoworkerAct } from '@rerun/contracts'

import { FrontBuddy } from '@/components/buddy/FrontBuddy'

const FACE_SIZE = 30
// What it holds stands past its own square, over this margin.
const TOOL_ROOM = 12

/** The coworker at the start of the line that says what it is doing, playing it. */
export function ChatFace({ agentId, act }: { agentId: string; act: CoworkerAct }) {
    return <FrontBuddy agentId={agentId} size={FACE_SIZE} act={act} style={{ marginEnd: act === 'rest' ? 0 : TOOL_ROOM }} />
}
