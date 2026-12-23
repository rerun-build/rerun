import type { AgentShareInclude, AgentShareLink, AgentSharePlan } from '@rerun/contracts'

import { actorFromContext } from '@/app/api/_auth/access'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { createAgentShare, planAgentShare } from '@/lib/agents/share-create'
import { createServiceRoleClient } from '@/supabase/serviceRole'

// « Send the coworker », for the web's dialog and the phone alike: what a copy would carry, then its link.
export async function planCoworkerCopy(ctx: WorkspaceContext, agentId: string): Promise<AgentSharePlan> {
    const { workspace_id } = (await assertPermissionOnAgent(agentId, 'coworkers.share', actorFromContext(ctx))).agent
    return planAgentShare(createServiceRoleClient(), agentId, workspace_id)
}

export async function createCoworkerCopyLink(ctx: WorkspaceContext, agentId: string, include: AgentShareInclude): Promise<AgentShareLink> {
    await assertPermissionOnAgent(agentId, 'coworkers.share', actorFromContext(ctx))
    const { url, warnings, reused } = await createAgentShare(ctx.supabase, { agentRowId: agentId, workspaceId: ctx.workspace.id, userId: ctx.userId, include })
    return { url, warnings, reused }
}
