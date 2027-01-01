import 'server-only'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

export async function engineAgentIdOf(agentId: string): Promise<string | null> {
    const { data } = await selectMaybeSingle(createServiceRoleClient(), 'agents', ['engine_agent_id'] as const, { id: agentId })
    return data?.engine_agent_id ?? null
}
