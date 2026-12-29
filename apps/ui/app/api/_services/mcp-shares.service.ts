import { AGENT_SHARE_MAX_COWORKERS, isUuid, resolveShareInclude, type AgentShareInclude } from '@rerun/contracts'
import type { Actor } from '@/app/api/_auth/access'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { workspaceFounderUserId } from '@/app/api/_auth/ownership'
import { assertCanManageShare, manageableShares, shareManageableAgentIds, withShareableCalls } from '@/lib/agents/share-access'
import { createAgentShare, planAgentShare } from '@/lib/agents/share-create'
import { listWorkspaceShares, revokeAgentShare } from '@/lib/agents/share-read'
import { requireAgreement, requireConfirmation, requireString } from '@/lib/mcp/args'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// The sharing half of the account MCP server (app/api/mcp/account/route.ts), the last one it reaches.
// A link is a transfer to one person behind an unguessable, revocable token, not a page anyone
// installs from.
//
// Every handler runs as the caller: the workspace for an API key, the member a foreman turn speaks
// for. A link exports a coworker's whole setup, so each one takes `manage` on its Box, the rule the
// share dialog holds to. The functions in lib/agents re-check the workspace against the row they load.

function requireId(args: Record<string, unknown>, field: string): string {
    const value = requireString(args[field], field)
    if (!isUuid(value)) throw new Error(`${field} must be the uuid of a ${field === 'shareId' ? 'share link, from list_agent_shares' : 'Rerun coworker, from list_agents'}.`)
    return value
}

// One coworker by `agentId`, or several under the same link by `agentIds`.
function requireCoworkers(args: Record<string, unknown>): string[] {
    if (args.agentIds === undefined) return [requireId(args, 'agentId')]
    if (args.agentId !== undefined) throw new Error('Pass agentId for one coworker or agentIds for several, not both.')
    const ids = Array.isArray(args.agentIds) ? [...new Set(args.agentIds)] : []
    if (ids.length === 0 || ids.length > AGENT_SHARE_MAX_COWORKERS || !ids.every(isUuid)) throw new Error(`agentIds must be a list of 1 to ${AGENT_SHARE_MAX_COWORKERS} uuids of Rerun coworkers, from list_agents.`)
    return ids
}

// What the confirmation is about, written for the person the model is going to ask.
function describeInclude(include: AgentShareInclude, count: number): string {
    const several = count > 1
    const carried = [include.memories && `the memories of ${several ? `these ${count} coworkers` : 'this coworker'}`, include.database && (several ? 'their private databases' : 'its private database'), include.files && `${several ? 'their' : 'its'} workspace files`].filter(Boolean) as string[]
    return carried.length === 1 ? carried[0] : `${carried.slice(0, -1).join(', ')} and ${carried[carried.length - 1]}`
}

export async function dispatchShareTool(actor: Actor, name: string, args: Record<string, unknown>): Promise<unknown> {
    const supabase = createServiceRoleClient()
    const workspaceId = actor.workspaceId

    switch (name) {
        case 'plan_agent_share': {
            const agentId = requireId(args, 'agentId')
            await assertPermissionOnAgent(agentId, 'coworkers.share', actor)
            const plan = withShareableCalls(await planAgentShare(supabase, agentId, workspaceId), await shareManageableAgentIds(actor))
            return {
                agentId,
                agentName: plan.agentName,
                contents: plan.contents,
                envKeyCount: plan.envKeyCount,
                mcpAuthCount: plan.mcpAuthCount,
                warnings: plan.warnings,
                calls: plan.calls,
                includeDefaults: resolveShareInclude(undefined),
            }
        }

        case 'create_agent_share': {
            const agentIds = requireCoworkers(args)
            const include = resolveShareInclude(args.include)
            await Promise.all(agentIds.map(agentId => assertPermissionOnAgent(agentId, 'coworkers.share', actor)))

            // Gated on the intention, not on the contents: unlike the dialog, which has already
            // priced the buckets on screen, knowing here whether a switch is empty would cost a
            // second round trip to the Box — and a model that turned `database` on has made a
            // decision either way.
            if (include.memories || include.database || include.files) requireAgreement(args, describeInclude(include, agentIds.length))

            const userId = actor.kind === 'user' ? actor.userId : await workspaceFounderUserId(workspaceId)
            if (!userId) throw new Error('This workspace has no member, so no author can be resolved from this key.')

            const { token, url, warnings, reused } = await createAgentShare(supabase, { agentRowIds: agentIds, workspaceId, userId, include })
            // The token is the capability. It travels inside the URL because that is the product,
            // never as a field of its own that invites recomposing a link instead of copying it.
            const { data: share } = await selectMaybeSingle(supabase, 'agent_shares', ['id'] as const, { token })

            return { shareId: share?.id ?? null, url, include, reused, warnings, expires: 'never' }
        }

        case 'list_agent_shares': {
            const [all, manageable] = await Promise.all([listWorkspaceShares(supabase, workspaceId), shareManageableAgentIds(actor)])
            const shares = manageableShares(all, manageable)
            return {
                shares: shares.map(share => ({
                    shareId: share.id,
                    url: share.url,
                    agentId: share.coworkers[0].agentId,
                    agentName: share.coworkers[0].name,
                    coworkers: share.coworkers,
                    createdAt: share.createdAt,
                    installCount: share.installCount,
                    include: share.include,
                })),
                activeCount: shares.length,
            }
        }

        case 'revoke_agent_share': {
            requireConfirmation(args, 'the shared copy behind this link, with every coworker it carries')
            const shareId = requireId(args, 'shareId')
            await assertCanManageShare(supabase, shareId, actor)
            await revokeAgentShare(supabase, shareId, workspaceId)
            return { shareId, revoked: true }
        }

        default:
            throw new Error(`Unknown tool: ${name}`)
    }
}
