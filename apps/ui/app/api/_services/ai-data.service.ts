import 'server-only'

import { rerunUpstreamModel, workspaceModelKey } from '@rerun/cloud/llm'
import { agentAddress, AI_REGIONS, mapWithConcurrency, RERUN_CONNECTION_ID, withSetBy, type AiDataSettings, type AiRegion, type CoworkersOffRegion } from '@rerun/contracts'

import { findWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import type { Database } from '@/app/api/database.types'
import { assertKeyReachesRegion, routeModels, routeServes, shortModelName } from '@/lib/ai/region-models'
import { getAgent } from '@/lib/engine/client'
import { forgetWorkspaceAiData } from '@/lib/workspace/ai-data.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'

const AGENT_READS = 4

// The coworkers whose model a regional route does not offer, Nova on Grok 4, by route. Only those on
// the Rerun connection: a coworker on a key of its own reaches its provider directly. A machine that
// does not answer, or a route whose list does not come back, flags nobody.
export async function coworkersOffRegion(workspaceId: number): Promise<CoworkersOffRegion> {
    const engine = await findWorkspaceEngine(workspaceId)
    if (!engine) return {}
    const { data: agents } = await selectMany(createServiceRoleClient(), 'agents', ['id', 'kind', 'name', 'engine_agent_id', 'disabled_at'] as const, { workspace_id: workspaceId })
    const running = (agents ?? []).filter(agent => agent.engine_agent_id && !agent.disabled_at)
    const models = await mapWithConcurrency(running, AGENT_READS, async agent => {
        const detail = await getAgent(engine.conn, agent.engine_agent_id!).catch(() => null)
        if (detail?.resolvedConnectionId !== RERUN_CONNECTION_ID || !detail.resolvedModel) return null
        const upstream = await rerunUpstreamModel(workspaceId, detail.resolvedModel)
        return upstream ? { agentId: agentAddress(agent), name: agent.name, upstream } : null
    })
    const onCredit = models.filter(model => model !== null)
    if (!onCredit.length) return {}
    const global = await routeModels('global')
    const off: CoworkersOffRegion = {}
    for (const region of AI_REGIONS) {
        if (region === 'global') continue
        const served = await routeModels(region)
        if (!served) continue
        const missing = onCredit.filter(model => !routeServes(served, model.upstream)).map(model => ({ agentId: model.agentId, name: model.name, model: shortModelName(model.upstream, global) }))
        if (missing.length) off[region] = missing
    }
    return off
}

// The keys a regional route would spend for this hub: the Rerun credit's and the hub's own. Rerun
// Cloud's are Business; a self-hosted operator's may not be, and is told so here rather than on every run.
export async function assertHubKeysReach(region: AiRegion): Promise<void> {
    const keys = [process.env.RERUN_MAX_API_KEY, process.env.OPENROUTER_API_KEY].filter((key): key is string => !!key)
    for (const key of new Set(keys)) await assertKeyReachesRegion(region, key)
}

// The keys that pay for one workspace's models on a regional route: its own, else its organization's for the
// levels they pay for, and the hub's for the ones on the credit.
export async function assertWorkspaceKeysReach(workspaceId: number, region: AiRegion): Promise<void> {
    if (region === 'global') return
    const { keys, credit } = await workspaceModelKey(workspaceId)
    if (credit) await assertHubKeysReach(region)
    for (const key of keys) await assertKeyReachesRegion(region, key)
}

// What its admins choose on its Privacy page: a locking organization's choice outranks it.
export async function writeWorkspaceAiData(workspaceId: number, settings: AiDataSettings): Promise<void> {
    const { error } = await createServiceRoleClient()
        .from('workspaces')
        .update<Database['public']['Tables']['workspaces']['Update']>({ ai_data: withSetBy(settings, 'workspace') })
        .eq('id', workspaceId)
    if (error) throw new Error(error.message)
    forgetWorkspaceAiData(workspaceId)
}
