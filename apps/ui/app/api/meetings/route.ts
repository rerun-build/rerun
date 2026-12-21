import type { MeetingSlots } from '@rerun/contracts'
import { meetingSlots } from '@rerun/cloud/engines'

import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { bearerToken } from '@/lib/secure-compare'

// How many calls the box may sit in at once: the engine does not know the size of its machine.
export async function GET(req: Request) {
    const engine = await authenticateEngineToken(bearerToken(req))
    if (!engine) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    return Response.json({ slots: await meetingSlots(engine.workspaceId) } satisfies MeetingSlots)
}
