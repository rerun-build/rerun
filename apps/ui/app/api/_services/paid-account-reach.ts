import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import { agentKindPolicy, type AgentKind } from '@rerun/contracts'

import { can, visibleSpaceIds, type Actor } from '@/app/api/_auth/access'
import { AuthorizationError } from '@/app/api/_auth/ownership'
import type { Database } from '@/app/api/database.types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'

export type AccountHolder = { kind: AgentKind; space_id: string | null }

export type PaidAccountReach = 'all' | ((holder: AccountHolder) => boolean)

// The accounts of the paid apps a member reaches, in the Vault as in each app's own window: all of
// them for a role that pays for them or sees every Box; otherwise those a coworker of a Box they see
// uses, those the Chief of Staff uses, whom every member reaches, and those no coworker uses yet.
export async function paidAccountReach(actor: Actor): Promise<PaidAccountReach> {
    if (can(actor, 'apps.paid')) return 'all'
    const visible = await visibleSpaceIds(actor)
    if (visible === 'all') return 'all'
    return holder => agentKindPolicy(holder.kind).reach === 'workspace' || visible.has(holder.space_id ?? '')
}

// `holder`: undefined for a coworker the hub no longer has, which names no Box the member sees.
const holderInReach = (reach: PaidAccountReach, holder: AccountHolder | undefined) => reach === 'all' || (holder !== undefined && reach(holder))

// `holders`: one per coworker bound to the account.
export function accountInReach(reach: PaidAccountReach, holders: Array<AccountHolder | undefined>): boolean {
    return reach === 'all' || holders.length === 0 || holders.some(holder => holderInReach(reach, holder))
}

// The coworkers bound to each of these accounts: whether the account is in reach, and those it names.
export async function accountHolders(supabase: SupabaseClient<Database>, reach: PaidAccountReach, connectionIds: string[]) {
    const { data: bindings } = connectionIds.length ? await selectMany(supabase, 'app_connection_agents', ['agent_id', 'connection_id'] as const, { connection_id: connectionIds }) : { data: [] }
    const { data: agents } = bindings?.length ? await selectMany(supabase, 'agents', ['id', 'name', 'kind', 'space_id'] as const, { id: bindings.map(binding => binding.agent_id) }) : { data: [] }
    const rowOf = new Map((agents ?? []).map(agent => [agent.id, agent]))
    const boundTo = (connectionId: string) => (bindings ?? []).filter(binding => binding.connection_id === connectionId).map(binding => binding.agent_id)
    return {
        inReach: (connectionId: string) => accountInReach(reach, boundTo(connectionId).map(id => rowOf.get(id))),
        named: (connectionId: string) => boundTo(connectionId).flatMap(id => (holderInReach(reach, rowOf.get(id)) ? [{ id, name: rowOf.get(id)?.name ?? null }] : [])),
    }
}

// An account out of reach answers as one that does not exist.
export async function assertPaidAccountInReach(actor: Actor, connectionId: string): Promise<void> {
    const reach = await paidAccountReach(actor)
    if (reach === 'all') return
    const holders = await accountHolders(createServiceRoleClient(), reach, [connectionId])
    if (!holders.inReach(connectionId)) throw new AuthorizationError('accountNotFound')
}
