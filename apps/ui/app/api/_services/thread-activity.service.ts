import 'server-only'

import { assertAgentAccess, type Actor } from '@/app/api/_auth/access'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { NOT_ARCHIVED, ownerFilterOf } from '@/app/api/_services/session-history.service'
import { listLiveRuns } from '@/lib/engine/client'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'
import type { ThreadActivities } from '@rerun/contracts'

// What the coworker is doing right now in each of its running threads the caller sees, read from the
// memory of its engine. A thread the engine says nothing of (an older one, a run that just ended) is left out.
export async function readThreadActivities(agentId: string, actor?: Actor): Promise<ThreadActivities> {
    const { actor: caller, agent } = await assertAgentAccess(agentId, 'use', actor)
    const owner = ownerFilterOf(agent, caller)
    if (!owner) return { activities: [] }
    const { data, error } = await selectMany(createServiceRoleClient(), 'sessions', ['id', 'engine_session_id'] as const, { agent_id: agent.id, kind: 'thread', status: 'working', ...NOT_ARCHIVED, ...owner.filter })
    if (error) throw error
    if (!data?.length) return { activities: [] }
    const target = await resolveAgentTarget(agentId, 'use', caller)
    const doingOf = new Map((await listLiveRuns(target.conn, target.engineAgentId)).map(run => [run.sessionId, run.doing]))
    return {
        activities: data.flatMap(row => {
            const doing = doingOf.get(row.engine_session_id)
            return doing ? [{ threadId: row.id, doing }] : []
        }),
    }
}
