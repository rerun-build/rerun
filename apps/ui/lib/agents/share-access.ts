import type { SupabaseClient } from '@supabase/supabase-js'
import { AccessDeniedError, can, managesEveryBox, type Actor } from '@/app/api/_auth/access'
import { assertPermissionOnAgent, spaceIdsWhereCan } from '@/app/api/_auth/permissions'
import type { Database } from '@/app/api/database.types'
import type { AgentSharePlan } from '@rerun/contracts'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { AppError } from '@/lib/i18n/action-error'

// A link exports the coworker's whole setup, so it belongs to whoever may share in its Box
// (`coworkers.share`): a member sees and revokes only those. A link whose coworker was deleted since is
// left to a role that manages every Box. A link of several coworkers hands them all over to whoever holds
// its address, so it takes the right to share each of them. The dialog and the foreman's share tools hold to the same rule.
export async function shareManageableAgentIds(actor: Actor): Promise<'all' | Set<string>> {
    const spaces = await spaceIdsWhereCan(actor, 'coworkers.share')
    if (spaces === 'all' || spaces.size === 0) return spaces
    const { data: agents } = await selectAll(createServiceRoleClient(), 'agents', ['id'] as const, { workspace_id: actor.workspaceId, space_id: [...spaces] })
    return new Set((agents ?? []).map(agent => agent.id))
}

export function manageableShares<T extends { coworkers: { agentId: string | null }[] }>(shares: T[], manageable: 'all' | Set<string>): T[] {
    if (manageable === 'all') return shares
    return shares.filter(({ coworkers }) => coworkers.every(({ agentId }) => agentId && manageable.has(agentId)))
}

// The coworkers a plan says it calls, down to the ones the person could add to the link.
export function withShareableCalls(plan: AgentSharePlan, manageable: 'all' | Set<string>): AgentSharePlan {
    return manageable === 'all' ? plan : { ...plan, calls: plan.calls.filter(id => manageable.has(id)) }
}

export async function assertCanManageShare(supabase: SupabaseClient<Database>, shareId: string, actor: Actor): Promise<void> {
    if (managesEveryBox(actor) && can(actor, 'coworkers.share')) return
    const { data: share } = await selectMaybeSingle(supabase, 'agent_shares', ['source_agent_id'] as const, { id: shareId, workspace_id: actor.workspaceId })
    if (!share) throw new AppError('shareLinkNotFound')
    const { data: teammates, error } = await selectMany(supabase, 'agent_share_teammates', ['source_agent_id'] as const, { share_id: shareId })
    if (error || !teammates) throw new Error(error?.message ?? 'The coworkers of the share link could not be read')
    for (const { source_agent_id } of [share, ...teammates]) {
        if (!source_agent_id) throw new AccessDeniedError()
        await assertPermissionOnAgent(source_agent_id, 'coworkers.share', actor)
    }
}
