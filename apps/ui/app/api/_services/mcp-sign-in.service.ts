import 'server-only'

import type { VaultItemSummary } from '@rerun/contracts'

import { assertAgentAccess, requireLightSessionActor, type Actor } from '@/app/api/_auth/access'
import { getCustomMcpServer, mcpServerLook } from '@/app/api/_services/custom-mcp.service'
import { coworkerVault } from '@/app/api/_services/vault.service'
import { findWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import { getVaultItemMcpStatuses } from '@/lib/engine/vault-client'
import { toCustomMcpServer } from '@/lib/services/custom-mcp'
import type { CustomMcpLiveStatus, McpSignInServer } from '@/lib/services/types'
import { featuresForActor } from '@/lib/workspace/features.server'

// The server a sign-in card names (request_mcp_sign_in): an entry of the workspace's Vault, or a server of
// the coworker's own. The Vault wins a shared name, as it does in a run (agentMcpServers of the engine).

// A coworker names the entries lent to it, the Chief of Staff every entry the person sees. A name two of
// them share stands for neither: the card never guesses which account it signs in.
export async function vaultSignInEntry(agentId: string, name: string, actor?: Actor): Promise<VaultItemSummary | null> {
    const resolved = actor ?? (await requireLightSessionActor())
    if (!(await featuresForActor(resolved)).vault) return null
    const { agent } = await assertAgentAccess(agentId, 'use', resolved)
    const vault = await coworkerVault(agentId, resolved)
    if (!vault) return null
    const reachable = agent.kind === 'foreman' ? [...vault.attached, ...vault.available] : vault.attached
    const named = reachable.filter(item => item.kind === 'mcp' && item.oauth?.serverName === name)
    return named.length === 1 ? named[0] : null
}

// `probe` off reads the entry without dialing its server: a receipt only names it. Whoever may not add to
// the Vault still gets the sign-in, whose start says why it is refused, as for a coworker's own server.
export async function vaultSignInServer(agentId: string, name: string, actor?: Actor, { probe = true }: { probe?: boolean } = {}): Promise<McpSignInServer | null> {
    const resolved = actor ?? (await requireLightSessionActor())
    const entry = await vaultSignInEntry(agentId, name, resolved)
    const declared = entry?.mcpServers.find(server => server.name === name)
    if (!entry || !declared) return null
    const [look, live] = await Promise.all([mcpServerLook(declared), probe ? liveAnswerOf(entry, name, resolved) : { status: 'unknown' as const }])
    return { server: toCustomMcpServer(declared, { displayName: entry.name, icon: look.icon }), ...live, vaultItemId: entry.id }
}

export async function mcpSignInServer(agentId: string, name: string, actor?: Actor): Promise<McpSignInServer | null> {
    return (await vaultSignInServer(agentId, name, actor)) ?? getCustomMcpServer(agentId, name, actor)
}

// An entry waiting on its sign-in is not dialed: there is no token to try.
async function liveAnswerOf(entry: VaultItemSummary, name: string, actor: Actor): Promise<{ status: CustomMcpLiveStatus; toolCount: number }> {
    if (entry.status === 'needs_auth') return { status: 'needs_auth', toolCount: 0 }
    const engine = await findWorkspaceEngine(actor.workspaceId)
    const statuses = engine ? await getVaultItemMcpStatuses(engine.conn, entry.id, [name]).catch(() => null) : null
    const answer = statuses?.find(probed => probed.name === name)
    return { status: answer?.status ?? 'unknown', toolCount: answer?.toolCount ?? 0 }
}
