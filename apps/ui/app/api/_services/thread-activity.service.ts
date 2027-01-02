import 'server-only'

import { assertAgentAccess, keepVisible, requireLightSessionActor, visibleAgentIds, type Actor } from '@/app/api/_auth/access'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { NOT_ARCHIVED, ownerFilterOf } from '@/app/api/_services/session-history.service'
import { findWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import { listLiveRuns } from '@/lib/engine/client'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectInBatches, selectMany } from '@/supabase/supabase-helpers'
import type { TeamActivities, ThreadActivities } from '@rerun/contracts'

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

// What each coworker the caller reaches is doing right now, General included, in one call to the machine:
// its most recent conversation at work the engine says something of.
export async function readTeamActivities(actor?: Actor): Promise<TeamActivities> {
    const caller = actor ?? (await requireLightSessionActor())
    const supabase = createServiceRoleClient()
    const [agents, visible] = await Promise.all([selectAll(supabase, 'agents', ['id', 'kind'] as const, { workspace_id: caller.workspaceId }), visibleAgentIds(caller)])
    if (agents.error) throw agents.error
    const ownerOf = new Map(keepVisible(agents.data ?? [], visible, agent => agent.id).flatMap(agent => {
        const owner = ownerFilterOf(agent, caller)
        return owner ? [[agent.id, owner.filter.owner_user_id] as const] : []
    }))
    if (ownerOf.size === 0) return { activities: [] }
    const { data, error } = await selectInBatches([...ownerOf.keys()], batch =>
        selectMany(supabase, 'sessions', ['agent_id', 'engine_session_id', 'owner_user_id'] as const, { agent_id: batch, status: 'working', ...NOT_ARCHIVED }, { column: 'updated_at', ascending: false })
    )
    if (error) throw error
    const working = (data ?? []).filter(row => {
        const owner = ownerOf.get(row.agent_id)
        return owner === undefined || row.owner_user_id === owner
    })
    if (working.length === 0) return { activities: [] }
    const engine = await findWorkspaceEngine(caller.workspaceId)
    if (!engine) return { activities: [] }
    const doingOf = new Map((await listLiveRuns(engine.conn)).map(run => [run.sessionId, run.doing]))
    const byAgent = new Map<string, TeamActivities['activities'][number]>()
    for (const row of working) {
        const doing = doingOf.get(row.engine_session_id)
        if (doing && !byAgent.has(row.agent_id)) byAgent.set(row.agent_id, { agentId: row.agent_id, doing })
    }
    return { activities: [...byAgent.values()] }
}
