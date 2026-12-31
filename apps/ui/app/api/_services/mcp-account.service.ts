import { RERUN_CONNECTION_ID } from '@rerun/contracts'

import { agentRowIdOfAnyId, type Actor } from '@/app/api/_auth/access'
import { includedModelsClosed, withOrganizationCatalog } from '@/ee/services/organization-workspace-models.service'
import { connectionBrand } from '@/lib/brand/connection'
import { brandConnections } from '@/lib/engine/ai-sources'
import { listConnections } from '@/lib/engine/client'
import type { BoxConnectionsList, EngineConnection } from '@/lib/engine/types'
import { assertToolAllowed } from '@/lib/workspace/features.server'

import { agentTools } from './mcp-account/agents'
import { boxTools } from './mcp-account/boxes'
import { callTools } from './mcp-account/calls'
import { connectorTools } from './mcp-account/connectors'
import type { AccountToolHandler } from './mcp-account/context'
import { dbTools } from './mcp-account/db'
import { emailTools } from './mcp-account/emails'
import { fileTools } from './mcp-account/files'
import { memoryTools } from './mcp-account/memories'
import { modelTools } from './mcp-account/models'
import { runTools } from './mcp-account/runs'
import { scheduleTools } from './mcp-account/schedules'
import { skillTools } from './mcp-account/skills'
import { triggerTools } from './mcp-account/triggers'
import { dispatchKnowledgeTool } from './mcp-knowledge.service'

// Dispatch for the account MCP server (app/api/mcp/account/route.ts). Every handler takes
// its workspace from the authenticated API key, never from an argument, and reaches agents
// only through resolveAgentTarget, or a Box through resolveSpaceTarget — the same ownership
// chokepoints the browser session uses. Each family of tools lives in ./mcp-account and reads
// its arguments through a zod schema (lib/mcp/args.ts).

const ACCOUNT_TOOLS = new Map<string, AccountToolHandler>(
    Object.entries({ ...boxTools, ...agentTools, ...modelTools, ...skillTools, ...memoryTools, ...fileTools, ...scheduleTools, ...triggerTools, ...runTools, ...callTools, ...dbTools, ...connectorTools, ...emailTools }),
)

// The keyless connection goes by the name of the workspace's brand, and is left out while nothing pays for it.
export async function listWorkspaceConnections(conn: EngineConnection): Promise<BoxConnectionsList> {
    const [list, brand, closed] = await Promise.all([listConnections(conn).then(list => withOrganizationCatalog(list, conn.workspaceId)), connectionBrand(conn), conn.workspaceId ? includedModelsClosed(conn.workspaceId) : false])
    const branded = brandConnections(list, brand)
    return closed ? { ...branded, connections: branded.connections.filter(connection => connection.id !== RERUN_CONNECTION_ID) } : branded
}

async function withAgentRowId(workspaceId: number, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const { agentId } = args
    return typeof agentId === 'string' ? { ...args, agentId: await agentRowIdOfAnyId(agentId, workspaceId) } : args
}

// `actor` is whose access the call runs with: the workspace for an API key, the member a foreman
// turn speaks for. `actorUserId` is the member recorded as the author of what the call starts (an
// API key's creator, the foreman's member). `apiKeyId`: the workspace API key the call came with.
export async function dispatchAccountTool(actor: Actor, name: string, rawArgs: Record<string, unknown>, { actorUserId = null, apiKeyId = null }: { actorUserId?: string | null; apiKeyId?: string | null } = {}): Promise<unknown> {
    const workspaceId = actor.workspaceId
    await assertToolAllowed(actor, name, rawArgs)
    const args = await withAgentRowId(workspaceId, rawArgs)
    const handler = ACCOUNT_TOOLS.get(name)
    // The other families live next door, chained in that order: what the workspace knows,
    // the conversations, the published pages, the template library, the Vault and sharing.
    // The last default is the one that answers for a name no file knows.
    if (!handler) return await dispatchKnowledgeTool(actor, name, args)
    const followerId = actor.kind === 'user' && actor.organizationStaff ? null : actorUserId
    return await handler({ actor, workspaceId, args, followerId, apiKeyId, listConnections: listWorkspaceConnections })
}
