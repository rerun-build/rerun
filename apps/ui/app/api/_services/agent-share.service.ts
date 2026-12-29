import { mapWithConcurrency, type AgentShareInclude, type AgentShareLink, type AgentSharePlan } from '@rerun/contracts'

import { actorFromContext } from '@/app/api/_auth/access'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { shareManageableAgentIds, withShareableCalls } from '@/lib/agents/share-access'
import { createAgentShare, planAgentShare } from '@/lib/agents/share-create'
import { createServiceRoleClient } from '@/supabase/serviceRole'

// « Send the coworker », for the web's dialog and the phone alike: what a copy would carry, then its link.
export async function planCoworkerCopy(ctx: WorkspaceContext, agentId: string): Promise<AgentSharePlan> {
    const [plan] = await planCoworkerCopies(ctx, [agentId])
    return plan
}

const PLANS_AT_ONCE = 4

// In the order asked.
export async function planCoworkerCopies(ctx: WorkspaceContext, agentIds: string[]): Promise<AgentSharePlan[]> {
    const actor = actorFromContext(ctx)
    await Promise.all(agentIds.map(agentId => assertPermissionOnAgent(agentId, 'coworkers.share', actor)))
    const manageable = await shareManageableAgentIds(actor)
    return mapWithConcurrency(agentIds, PLANS_AT_ONCE, async agentId => withShareableCalls(await planAgentShare(createServiceRoleClient(), agentId, ctx.workspace.id), manageable))
}

export async function createCoworkerCopyLink(ctx: WorkspaceContext, agentIds: string[], include: AgentShareInclude): Promise<AgentShareLink> {
    await Promise.all(agentIds.map(agentId => assertPermissionOnAgent(agentId, 'coworkers.share', actorFromContext(ctx))))
    const { url, warnings, reused } = await createAgentShare(ctx.supabase, { agentRowIds: agentIds, workspaceId: ctx.workspace.id, userId: ctx.userId, include })
    return { url, warnings, reused }
}
