import { RERUN_MODELS, RERUN_TIERS, type RerunCatalogModel, type RerunUpstreamModels } from '@rerun/contracts'
import { RERUN_UPSTREAM_MODELS } from '@/lib/engine/constants'
import { bearerToken } from '@/lib/secure-compare'
import { workspaceModelPlanOf } from '@/ee/services/organization-workspace-models.service'
import { getWorkspaceBudgetByEngineKey } from '@/ee/services/rerunBudget.service'
import { allowedEntries, nearestLevel, upstreamModelOf } from './workspace-model-route'

// The same resolution as the proxy, for the box that asks. A box of an organization's workspace also
// learns the models of the catalogue it may run on top of the tiers, which a box keeps to itself.
export async function GET(req: Request) {
    const token = bearerToken(req)
    const resolved = token ? await getWorkspaceBudgetByEngineKey(token) : null
    if (!resolved) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const plan = await workspaceModelPlanOf(resolved.workspaceId)
    const tierModels = Object.fromEntries(
        RERUN_TIERS.map(tier => {
            // A tier the profile left out runs on the nearest level, as the proxy serves it.
            const entry = plan && (plan.catalog.find(candidate => candidate.tier === tier) ?? nearestLevel(allowedEntries(plan), tier))
            return [RERUN_MODELS[tier], entry ? upstreamModelOf(entry, RERUN_UPSTREAM_MODELS) : RERUN_UPSTREAM_MODELS[tier]]
        }),
    )
    if (!plan) return Response.json({ models: tierModels } satisfies RerunUpstreamModels)

    const own = allowedEntries(plan).filter(entry => !entry.tier)
    const catalog: RerunCatalogModel[] = own.map(entry => ({ id: entry.id, label: entry.name ?? entry.id, contextWindow: entry.contextLength }))
    const models = { ...tierModels, ...Object.fromEntries(own.map(entry => [entry.id, upstreamModelOf(entry, RERUN_UPSTREAM_MODELS)])) }
    return Response.json({ models, catalog } satisfies RerunUpstreamModels)
}
