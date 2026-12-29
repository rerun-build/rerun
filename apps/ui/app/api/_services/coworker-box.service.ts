import 'server-only'

import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { setBrainAgentBoxes } from '@/lib/engine/client'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

// The Box a coworker sits in, from its id on the engine: what the hub reads to pick the routes it follows.
export async function coworkerSpaceId(workspaceId: number | undefined, engineAgentId: string): Promise<string | null> {
    if (workspaceId === undefined) return null
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'agents', ['space_id'] as const, { workspace_id: workspaceId, engine_agent_id: engineAgentId })
    if (error) throw error
    return data?.space_id ?? null
}

// The Brain files what a coworker adds under its Box, but the Boxes live here: the engine gets the
// whole map in one call. Sent when a coworker is made or moves and each time the Brain opens, which
// also brings back an engine that missed a move. A failure only leaves the map as it was.
export async function syncCoworkerBoxes(workspaceId: number): Promise<void> {
    try {
        const supabase = createServiceRoleClient()
        const { data: agents, error } = await selectMany(supabase, 'agents', ['engine_agent_id', 'space_id'] as const, { workspace_id: workspaceId, kind: 'coworker' })
        if (error) throw error
        const boxes = Object.fromEntries((agents ?? []).filter(agent => agent.engine_agent_id).map(agent => [agent.engine_agent_id as string, agent.space_id]))
        await setBrainAgentBoxes(await getWorkspaceConnection(workspaceId), boxes)
    } catch (err) {
        console.error(`[coworker-box] the Brain of workspace ${workspaceId} kept its previous Boxes`, err)
    }
}
