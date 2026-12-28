import { parseCoworkerLook } from '@rerun/contracts'
import { z } from 'zod'

import type { Actor } from '@/app/api/_auth/access'
import type { Json } from '@/app/api/database.types'
import type { BoxConnectionsList, EngineConnection } from '@/lib/engine/types'
import { mcpArg } from '@/lib/mcp/args'
import type { InstalledService } from '@/lib/services/types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'

// What every handler of the account MCP server gets. The workspace always comes from the
// authenticated actor, never from an argument.
export type AccountToolContext = {
    actor: Actor
    workspaceId: number
    args: Record<string, unknown>
    // The member who follows what the call starts, null when nobody should.
    followerId: string | null
    // The workspace API key the call came with, null from the Chief of Staff or an organization.
    apiKeyId?: string | null
    // The AI connections of the machine as the workspace sees them, its organization's catalog and
    // brand included.
    listConnections: (conn: EngineConnection) => Promise<BoxConnectionsList>
}

export type AccountToolHandler = (ctx: AccountToolContext) => Promise<unknown>

// What the tools of one coworker take, and those of one of its skills, routines or triggers.
export const agentIdArgs = z.object({ agentId: mcpArg.required('agentId') })
export const agentSlugArgs = z.object({ agentId: mcpArg.required('agentId'), slug: mcpArg.required('slug') })

// `key` is what detach_connector and the app address one account by, `slug` the app it belongs to.
export function connectorView({ key, slug, name, label, status }: InstalledService) {
    return { key, slug, name, label, status }
}

// A picture is up to 24,000 characters of base64: a tool result names it without carrying it.
function lookForTools(stored: Json | null) {
    const look = parseCoworkerLook(stored)
    return look?.sticker?.kind === 'image' ? { ...look, sticker: { kind: 'image' as const } } : stored
}

export async function listWorkspaceAgents(workspaceId: number, spaceId?: string) {
    const supabase = createServiceRoleClient()
    const { data } = await selectMany(
        supabase,
        'agents',
        ['id', 'name', 'handle', 'description', 'status', 'space_id', 'created_at', 'look'] as const,
        spaceId ? { workspace_id: workspaceId, space_id: spaceId } : { workspace_id: workspaceId, kind: 'coworker' },
        { column: 'created_at', ascending: false },
    )
    return (data ?? []).map(agent => ({ ...agent, look: lookForTools(agent.look) }))
}
