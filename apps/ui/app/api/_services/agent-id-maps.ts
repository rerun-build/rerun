import { FOREMAN_AGENT_ID } from '@rerun/contracts'

import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'

type AgentIdMaps = { toEngine: Map<string, string>; toHub: Map<string, string> }

// The coworkers of a workspace, by the id the hub gives them and the one their engine does. The Chief of
// Staff, the same on both sides, is left out.
export async function agentIdMaps(workspaceId: number): Promise<AgentIdMaps> {
    const { data, error } = await selectMany(createServiceRoleClient(), 'agents', ['id', 'engine_agent_id'] as const, { workspace_id: workspaceId })
    if (error) throw new Error(error.message)
    const pairs = (data ?? []).flatMap(agent => (agent.engine_agent_id && agent.engine_agent_id !== FOREMAN_AGENT_ID ? [[agent.id, agent.engine_agent_id] as const] : []))
    return { toEngine: new Map(pairs), toHub: new Map(pairs.map(([hub, engine]) => [engine, hub])) }
}
