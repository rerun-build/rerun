import 'server-only'
import { findWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import type { PublishedEntry } from '@/lib/published/gate'
import type { MachineTarget } from '@/lib/services/publish-machine'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

export async function engineAgentIdOf(agentId: string): Promise<string | null> {
    const { data } = await selectMaybeSingle(createServiceRoleClient(), 'agents', ['engine_agent_id'] as const, { id: agentId })
    return data?.engine_agent_id ?? null
}

// The machine a link's bytes are written to and removed from, null when its workspace has none.
export async function publishedMachineOf(link: Pick<PublishedEntry, 'workspace_id' | 'agent_id'>): Promise<MachineTarget | null> {
    const [engine, engineAgentId] = await Promise.all([findWorkspaceEngine(link.workspace_id), engineAgentIdOf(link.agent_id)])
    return engine && engineAgentId ? { conn: engine.conn, engineAgentId } : null
}
