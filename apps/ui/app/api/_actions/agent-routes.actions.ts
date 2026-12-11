'use server'

import { updateAgentConfigAction } from '@/app/api/_actions/agent.actions'
import { requireWorkspaceId } from '@/app/api/_auth/ownership'
import { agentBoxSupports, saveWhenAgentBoxSupports } from '@/app/api/_services/agent-capability.service'
import { assertRoutesOffered } from '@/app/api/_services/ai-connection.service'
import { supportsModelRoutes } from '@/lib/engine/client'
import { refusal, refusalOf, type SuccessResult } from '@/lib/i18n/action-error'
import { modelRouteListSchema, type ModelRoute } from '@rerun/contracts'

// Whether the box of this coworker keeps routes per coworker: the panel offers them only then.
export async function getAgentRoutesSupportAction(agentId: string): Promise<boolean> {
    return agentBoxSupports(agentId, supportsModelRoutes).catch(() => false)
}

// `null` follows the workspace's routes again. A route runs on a model the workspace may pick.
export async function updateAgentRoutesAction(agentId: string, routes: ModelRoute[] | null): Promise<SuccessResult> {
    const parsed = routes === null ? null : modelRouteListSchema.safeParse(routes)
    if (parsed && !parsed.success) return { success: false, ...refusal('setRoutesFailed') }
    try {
        const workspaceId = await requireWorkspaceId()
        await assertRoutesOffered(workspaceId, parsed?.data ?? [])
    } catch (err) {
        return { success: false, ...refusalOf(err, 'setRoutesFailed') }
    }
    return saveWhenAgentBoxSupports(agentId, supportsModelRoutes, 'smartRoutingNeedsUpdate', () => updateAgentConfigAction(agentId, { routes: parsed?.data ?? null }))
}
