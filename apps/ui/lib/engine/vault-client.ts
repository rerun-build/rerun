import {
    vaultDeleteResultSchema,
    vaultItemSummarySchema,
    vaultItemUsageSchema,
    vaultOAuthClientSchema,
    type CreateVaultItemInput,
    type InstanceVaultItemInput,
    type MoveAgentKeysToVaultInput,
    type UpdateVaultItemEnvInput,
    type UpdateVaultItemHealthInput,
    type UpdateVaultItemInput,
    type VaultDeleteResult,
    type VaultItemSummary,
    type VaultOAuthClient,
} from '@rerun/contracts'
import { z } from 'zod'

import { EngineRequestError, request, type McpTokenBundle } from './client'
import { engineMcpServerStatusListSchema, type EngineConnection, type EngineMcpServerStatus } from './types'

// The workspace's Vault on its box. No call here carries a stored value back, but one: the engine
// answers with names (variables, servers holding a token), a value only travels inbound. The
// exception is the secret of an OAuth app a person registered at the provider (getVaultOAuthClient),
// which the hub needs to sign in and exchange the code.

const itemListSchema = z.object({ items: z.array(vaultItemSummarySchema) })
const keysSchema = z.object({ keys: z.array(z.string()) })

const itemPath = (id: string) => `/vault/${encodeURIComponent(id)}`

// `agentId` (the box's own id of a coworker) narrows the list to what that coworker draws on.
export async function listVaultItems(conn: EngineConnection, agentId?: string, init: RequestInit = {}): Promise<VaultItemSummary[]> {
    const query = agentId ? `?agent=${encodeURIComponent(agentId)}` : ''
    return request(conn, `/vault${query}`, { ...init, method: 'GET' }, d => itemListSchema.parse(d).items)
}

export async function getVaultItem(conn: EngineConnection, id: string): Promise<VaultItemSummary> {
    return request(conn, itemPath(id), { method: 'GET' }, d => vaultItemSummarySchema.parse(d))
}

export async function createVaultItem(conn: EngineConnection, input: CreateVaultItemInput): Promise<VaultItemSummary> {
    return request(conn, '/vault', { method: 'POST', body: JSON.stringify(input) }, d => vaultItemSummarySchema.parse(d))
}

export async function moveAgentKeysToVault(conn: EngineConnection, input: MoveAgentKeysToVaultInput): Promise<VaultItemSummary> {
    return request(conn, '/vault/from-agent-keys', { method: 'POST', body: JSON.stringify(input) }, d => vaultItemSummarySchema.parse(d))
}

export async function patchVaultItem(conn: EngineConnection, id: string, patch: UpdateVaultItemInput): Promise<VaultItemSummary> {
    return request(conn, itemPath(id), { method: 'PATCH', body: JSON.stringify(patch) }, d => vaultItemSummarySchema.parse(d))
}

export async function updateVaultItemEnv(conn: EngineConnection, id: string, input: UpdateVaultItemEnvInput): Promise<string[]> {
    return request(conn, `${itemPath(id)}/env`, { method: 'PATCH', body: JSON.stringify(input) }, d => keysSchema.parse(d).keys)
}

// Only once the box says so (`supportsVaultInstance`): an older one answers 404.
export async function instanceVaultItem(conn: EngineConnection, id: string, input: InstanceVaultItemInput): Promise<VaultItemSummary> {
    return request(conn, `${itemPath(id)}/instance`, { method: 'POST', body: JSON.stringify(input) }, d => vaultItemSummarySchema.parse(d))
}

export async function attachVaultItem(conn: EngineConnection, id: string, engineAgentId: string): Promise<VaultItemSummary> {
    return request(conn, `${itemPath(id)}/agents/${encodeURIComponent(engineAgentId)}`, { method: 'PUT' }, d => vaultItemSummarySchema.parse(d))
}

export async function detachVaultItem(conn: EngineConnection, id: string, engineAgentId: string): Promise<VaultItemSummary> {
    return request(conn, `${itemPath(id)}/agents/${encodeURIComponent(engineAgentId)}`, { method: 'DELETE' }, d => vaultItemSummarySchema.parse(d))
}

// The OAuth app a person registered at the provider for this entry, its secret included. None for an
// entry signed in with a client the hub registers or keeps itself.
export async function getVaultOAuthClient(conn: EngineConnection, item: Pick<VaultItemSummary, 'id' | 'oauth'>): Promise<VaultOAuthClient | undefined> {
    if (!item.oauth?.client) return undefined
    return request(conn, `${itemPath(item.id)}/oauth-client`, { method: 'GET' }, d => vaultOAuthClientSchema.parse(d))
}

export async function putVaultToken(conn: EngineConnection, id: string, serverName: string, token: McpTokenBundle): Promise<void> {
    await request(conn, `${itemPath(id)}/tokens/${encodeURIComponent(serverName)}`, { method: 'PUT', body: JSON.stringify(token) }, () => null)
}

export async function deleteVaultToken(conn: EngineConnection, id: string, serverName: string): Promise<void> {
    await request(conn, `${itemPath(id)}/tokens/${encodeURIComponent(serverName)}`, { method: 'DELETE' }, () => null)
}

export async function getVaultItemUsage(conn: EngineConnection, id: string): Promise<string[]> {
    return request(conn, `${itemPath(id)}/usage`, { method: 'GET' }, d => vaultItemUsageSchema.parse(d).agentIds)
}

export async function deleteVaultItem(conn: EngineConnection, id: string): Promise<VaultDeleteResult> {
    return request(conn, itemPath(id), { method: 'DELETE' }, d => vaultDeleteResultSchema.parse(d))
}

// Dials the item's remote servers with its own variables, held by a coworker or not. Null from an
// engine that predates the route, or for an item gone since: there is nothing to test.
export async function getVaultItemMcpStatuses(conn: EngineConnection, id: string, names: string[]): Promise<EngineMcpServerStatus[] | null> {
    const query = new URLSearchParams(names.map(name => ['name', name])).toString()
    try {
        return await request(conn, `${itemPath(id)}/mcp-servers/status?${query}`, { method: 'GET', signal: AbortSignal.timeout(20_000) }, d => engineMcpServerStatusListSchema.parse(d).servers)
    } catch (e) {
        if (e instanceof EngineRequestError && e.status === 404) return null
        throw e
    }
}

// Records what a test of the item found. Null from an engine that predates the route: the result is
// shown, not kept.
export async function putVaultItemHealth(conn: EngineConnection, id: string, health: UpdateVaultItemHealthInput): Promise<VaultItemSummary | null> {
    try {
        return await request(conn, `${itemPath(id)}/health`, { method: 'PUT', body: JSON.stringify(health) }, d => vaultItemSummarySchema.parse(d))
    } catch (e) {
        if (e instanceof EngineRequestError && e.status === 404) return null
        throw e
    }
}
