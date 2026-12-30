import 'server-only'

import { paidAppFlag, unbindAgent } from '@rerun/cloud/apps.server'
import { agentAddress, agentKindPolicy } from '@rerun/contracts'

import { requireLightSessionActor, visibleSpaceIds, type Actor } from '@/app/api/_auth/access'
import { AuthorizationError } from '@/app/api/_auth/ownership'
import { assertPermission, assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import type { Database } from '@/app/api/database.types'
import { appInfo } from '@/lib/apps/catalog'
import { syncAppConnector } from '@/lib/apps/bindings'
import { isLinkupSlug } from '@/lib/apps/registry'
import { APP_SLUGS, isAppSlug, SLOT_HOLDING_STATUSES, type AppConnectionStatus, type AppSlug } from '@/lib/apps/types'
import type { VaultPaidAccount } from '@/lib/vault/types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { attachAgentToConnection, detachAgentFromConnection } from './apps.service'
import { installService, uninstallService } from './services.service'
import { accountInReach, assertPaidAccountInReach, paidAccountReach } from './paid-account-reach'

type ConnectionUpdate = Database['public']['Tables']['app_connections']['Update']

// The accounts of the paid apps (LinkedIn Pro, WhatsApp Pro), as the Vault lists them. They already
// belong to the workspace, in Supabase, with their slots and their bill: the Vault only shows them and
// attaches coworkers to them through the paid apps' own path, nothing about them moves.

export async function vaultPaidAccounts(actor?: Actor): Promise<VaultPaidAccount[]> {
    const resolved = actor ?? (await requireLightSessionActor())
    const slugs = (await Promise.all(APP_SLUGS.map(async slug => ((await paidAppFlag(slug)) ? slug : null)))).filter((slug): slug is AppSlug => slug !== null)
    if (slugs.length === 0) return []
    const supabase = createServiceRoleClient()
    const { data: rows } = await selectMany(supabase, 'app_connections', ['id', 'app_slug', 'label', 'status', 'ask_before_posting'] as const, { workspace_id: resolved.workspaceId, app_slug: slugs, status: [...SLOT_HOLDING_STATUSES] }, { column: 'created_at', ascending: true })
    const connections = rows ?? []
    if (connections.length === 0) return []
    const { data: bindings } = await selectMany(supabase, 'app_connection_agents', ['agent_id', 'connection_id'] as const, { connection_id: connections.map(connection => connection.id) })
    const { data: agents } = bindings?.length ? await selectMany(supabase, 'agents', ['id', 'kind', 'space_id'] as const, { id: bindings.map(binding => binding.agent_id) }) : { data: [] }
    const [visible, reach] = await Promise.all([visibleSpaceIds(resolved), paidAccountReach(resolved)])
    const rowOf = new Map((agents ?? []).map(agent => [agent.id, agent]))
    // The Vault names each coworker by the id the app calls it by: the Chief of Staff by its address,
    // which every member reaches.
    const listed = (agentId: string): string | null => {
        const agent = rowOf.get(agentId)
        if (!agent) return null
        if (agentKindPolicy(agent.kind).reach === 'workspace') return agentAddress(agent)
        return visible === 'all' || visible.has(agent.space_id ?? '') ? agent.id : null
    }
    return connections.flatMap(connection => {
        const bound = (bindings ?? []).filter(binding => binding.connection_id === connection.id).map(binding => binding.agent_id)
        if (!accountInReach(reach, bound.map(agentId => rowOf.get(agentId)))) return []
        const seen = bound.flatMap(agentId => listed(agentId) ?? [])
        const slug = connection.app_slug as AppSlug
        return [{ slug, name: appInfo(slug).name, serviceSlug: appInfo(slug).serviceSlug, connectionId: connection.id, label: connection.label, status: connection.status as AppConnectionStatus, agentIds: seen, hiddenAgents: bound.length - seen.length, ...(isLinkupSlug(slug) ? { askBeforeWriting: connection.ask_before_posting } : {}) }]
    })
}

// An account signed in through Linkup is lent to the coworkers that act with it. A coworker's Slack
// app is that coworker in Slack: a second coworker on it would post under the first one's name, and
// taking the first one off would leave its app in Slack with nobody behind it.
function assertLendable(slug: AppSlug): void {
    if (!isLinkupSlug(slug)) throw new Error(`A coworker's ${appInfo(slug).providerLabel} app is its own: add the coworker to ${appInfo(slug).providerLabel} or take it out from ${appInfo(slug).name} in the app.`)
}

// Whether a coworker asks before what it posts or sends with the account. The engine holds it on the
// connector of each coworker, so the setting is copied on all of those acting with the account: one
// left behind would go on posting alone, so the setting then goes back to what it was. The guard is the person's, as on
// an entry of the Vault: a coworker's run may switch it on, never off.
export async function setPaidAccountAskBeforePosting(connectionId: string, ask: boolean, actor?: Actor): Promise<void> {
    const resolved = actor ?? (await requireLightSessionActor())
    await assertPermission(resolved, 'apps.paid', 'adminOnlyPaidApps')
    if (!ask && resolved.kind === 'user' && resolved.throughCoworker) throw new Error('A coworker cannot switch off Ask before posting: the person does it in the Vault')
    const supabase = createServiceRoleClient()
    const { data: connection } = await selectMaybeSingle(supabase, 'app_connections', ['app_slug', 'ask_before_posting'] as const, { id: connectionId, workspace_id: resolved.workspaceId, status: { neq: 'deleted' } })
    if (!connection || !isAppSlug(connection.app_slug)) throw new AuthorizationError('accountNotFound')
    const slug = connection.app_slug
    assertLendable(slug)
    const { data: bindings, error: unread } = await selectMany(supabase, 'app_connection_agents', ['agent_id'] as const, { connection_id: connectionId })
    if (unread) throw new Error(`Failed to read who acts with account ${connectionId}: ${unread.message}`)
    const save = async (value: boolean) => {
        const { error } = await supabase.from('app_connections').update<ConnectionUpdate>({ ask_before_posting: value, updated_at: new Date().toISOString() }).eq('id', connectionId)
        if (error) throw new Error(`Failed to save Ask before posting of account ${connectionId}: ${error.message}`)
        return Promise.allSettled((bindings ?? []).map(({ agent_id: agentId }) => syncAppConnector(supabase, agentId, slug)))
    }
    const missed = (await save(ask)).find(result => result.status === 'rejected')
    if (!missed) return
    await save(connection.ask_before_posting)
    throw missed.reason
}

// What ticking the account in the coworker's Apps tab does: the app's connector on the coworker if it
// has none yet, and the account next to those it already holds.
export async function attachVaultPaidAccount(slug: AppSlug, connectionId: string, agentId: string, actor?: Actor): Promise<void> {
    assertLendable(slug)
    const { actor: resolved } = await assertPermissionOnAgent(agentId, 'apps.connect', actor)
    await assertPaidAccountInReach(resolved, connectionId)
    await installService(agentId, appInfo(slug).serviceSlug, {}, undefined, resolved)
    await attachAgentToConnection(slug, agentId, connectionId, resolved)
}

// The coworker stops acting with the account, which stays connected. Its other accounts of the app
// keep their wake-ups, and the connector only goes with the last one.
export async function detachVaultPaidAccount(slug: AppSlug, connectionId: string, agentId: string, actor?: Actor): Promise<void> {
    assertLendable(slug)
    const { actor: resolved, agent } = await assertPermissionOnAgent(agentId, 'apps.connect', actor)
    const supabase = createServiceRoleClient()
    const { data: bindings } = await selectMany(supabase, 'app_connection_agents', ['connection_id'] as const, { agent_id: agent.id, app_slug: slug })
    if (!bindings?.some(binding => binding.connection_id === connectionId)) return
    if (bindings.length > 1) return detachAgentFromConnection(slug, agentId, connectionId, resolved)
    await uninstallService(agentId, appInfo(slug).serviceSlug, resolved)
    // A binding whose connector was already gone outlives the uninstall: drop it here.
    await unbindAgent(supabase, resolved.workspaceId, agent.id, slug)
}
