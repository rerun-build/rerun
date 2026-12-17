import { workspaceActor, type Actor } from '@/app/api/_auth/access'
import { assertPermissionInSpace } from '@/app/api/_auth/permissions'
import { getAgent } from '@/lib/engine/client'
import { asString } from '@/lib/mcp/args'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { resolveAgentTarget } from './chat.service'
import { dispatchAccountTool } from './mcp-account.service'

const CREATE_AGENT_HUB_TOOLS = new Set(['list_spaces', 'create_agent'])

export function isCreateAgentHubTool(name: string): boolean {
    return CREATE_AGENT_HUB_TOOLS.has(name)
}

// A coworker of the box, with its `createAgent` capability on, creates coworkers. With a person behind
// its run, in a Box where their role creates coworkers, which is its own (the hub's actor manages no other
// Box through a coworker); with nobody, as the workspace, in its own Box only. What it creates holds no
// more than it holds itself, and cannot create in turn: the person who switched one coworker on never
// finds a chain of them they did not allow.
export async function dispatchCreateAgentHubTool(callerAgentId: string, workspaceId: number, name: string, args: Record<string, unknown>, actor: Actor = workspaceActor(workspaceId)): Promise<unknown> {
    const { conn, engineAgentId } = await resolveAgentTarget(callerAgentId, 'use', actor)
    const { config } = await getAgent(conn, engineAgentId)
    if (!config.tools.createAgent) throw new Error('Creating coworkers is switched off for this coworker.')

    if (name === 'list_spaces') return dispatchAccountTool(actor, 'list_spaces', {})

    const ownSpaceId = await spaceIdOf(callerAgentId)
    const spaceId = asString(args.spaceId) ?? ownSpaceId
    if (!spaceId) throw new Error('This coworker sits in no Box to create coworkers in.')
    if (actor.kind === 'workspace' && spaceId !== ownSpaceId) throw new Error('With nobody behind this run, a coworker creates coworkers in its own Box only.')
    await assertPermissionInSpace(spaceId, 'coworkers.create', actor)

    return dispatchAccountTool(actor, 'create_agent', {
        name: args.name,
        description: asString(args.description),
        soul: asString(args.soul),
        spaceId,
        tools: { ...config.tools, createAgent: false },
        selfImprovement: config.selfImprovement,
    })
}

// A failed read throws: falling back would drop the new coworker into another Box than its creator's.
async function spaceIdOf(agentId: string): Promise<string | undefined> {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'agents', ['space_id'] as const, { id: agentId })
    if (error) throw new Error(`Could not read the Box of coworker ${agentId}: ${error.message}`)
    return data?.space_id ?? undefined
}
