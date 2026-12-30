import 'server-only'

import type { VaultItemSummary } from '@rerun/contracts'

import { ApiError } from '@/lib/api-error'
import { deleteMcpToken, putMcpToken, supportsVault, type McpTokenBundle } from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'
import { deleteVaultToken, listVaultItems, putVaultToken } from '@/lib/engine/vault-client'
import { refusal } from '@/lib/i18n/action-error'
import { engineRefreshFields } from '@/lib/mcp-oauth'

function holdsServer(item: VaultItemSummary, serverName: string): boolean {
    return item.mcpServers.some(server => server.name === serverName) || [item.oauth?.serverName, item.managed?.serverName].includes(serverName)
}

// The Vault item a coworker draws this server from, or null when the server is the coworker's own
// (or the box keeps no Vault). The run dials the item's server and reads the item's token, so a
// sign-in made from the coworker has to land there.
async function vaultItemHoldingServer(conn: EngineConnection, engineAgentId: string, serverName: string): Promise<VaultItemSummary | null> {
    if (!(await supportsVault(conn))) return null
    const items = await listVaultItems(conn, engineAgentId)
    return items.find(item => holdsServer(item, serverName)) ?? null
}

const signInForAnotherServer = () => new ApiError(409, refusal('signInForAnotherServer'))

// The token of an MCP sign-in lands on the entry it was started for, if the entry still signs in at
// the server and the address it was made at.
export async function putSignInToken(conn: EngineConnection, item: Pick<VaultItemSummary, 'id' | 'oauth'>, signIn: { serverName: string; mcpUrl?: string; token: McpTokenBundle }): Promise<void> {
    const { serverName, mcpUrl, token } = signIn
    if (!item.oauth || serverName !== item.oauth.serverName || mcpUrl !== item.oauth.url) throw signInForAnotherServer()
    await putVaultToken(conn, item.id, serverName, { ...token, ...engineRefreshFields({ ...token, mcpUrl }) })
}

// `mcpUrl` is the address an MCP sign-in was made at. A managed one has none: its provider sets it.
export async function putConnectorToken(conn: EngineConnection, engineAgentId: string, serverName: string, token: McpTokenBundle, mcpUrl?: string): Promise<void> {
    const item = await vaultItemHoldingServer(conn, engineAgentId, serverName)
    if (!item) return putMcpToken(conn, engineAgentId, serverName, token)
    const address = item.oauth?.serverName === serverName ? item.oauth.url : item.mcpServers.find(server => server.name === serverName)?.url
    if (mcpUrl && address && mcpUrl !== address) throw signInForAnotherServer()
    await putVaultToken(conn, item.id, serverName, token)
}

export async function deleteConnectorToken(conn: EngineConnection, engineAgentId: string, serverName: string): Promise<void> {
    const item = await vaultItemHoldingServer(conn, engineAgentId, serverName)
    if (item) await deleteVaultToken(conn, item.id, serverName)
    else await deleteMcpToken(conn, engineAgentId, serverName)
}
