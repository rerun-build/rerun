import { RERUN_MODELS, rerunTierOf, type CatalogEntry, type RerunTier, type WorkspaceModelSettings } from '@rerun/contracts'

// Who pays for the models of a workspace of an organization, and with what.
export type ModelKeyHolder = { holder: 'workspace'; workspaceId: number } | { holder: 'organization'; organizationId: string }

// Everything the hub needs to serve a model to one workspace of an organization, read in one go.
export type WorkspaceModelPlan = {
    organizationId: string
    // What the workspace picks from: the organization's whole catalogue on a key, the three tiers on the credit.
    catalog: CatalogEntry[]
    // Null: the workspace follows the organization (every entry, the organization's cap).
    settings: WorkspaceModelSettings | null
    // The workspace's own key, else the organization's; null: the models spend the Rerun credit.
    key: { sealed: string; error: string | null; owner: ModelKeyHolder } | null
    capMicros: number | null
}

// A list none of whose models the catalogue still holds (taken off the Models page, or a key removed
// and the workspace back on the three tiers) offers the whole catalogue: a workspace is never left
// with nothing to run.
export function allowedEntries(plan: Pick<WorkspaceModelPlan, 'catalog' | 'settings'>): CatalogEntry[] {
    const allowed = plan.settings?.allowed
    const kept = allowed ? plan.catalog.filter(entry => allowed.includes(entry.id)) : []
    return kept.length ? kept : plan.catalog
}

// The model new coworkers start on: the one the organization named, while it stays allowed.
export function defaultEntry(plan: Pick<WorkspaceModelPlan, 'catalog' | 'settings'>): CatalogEntry | null {
    const allowed = allowedEntries(plan)
    return allowed.find(entry => entry.id === plan.settings?.defaultModel) ?? allowed.find(entry => entry.id === RERUN_MODELS.balanced) ?? allowed[0] ?? null
}

export type ServedModel = { entry: CatalogEntry } | { refused: 'not_allowed' }

// The entry a box asks for by its id. An id the catalogue does not hold reads as a tier, as it always
// has (a box provisioned before the aliases asks under an OpenRouter id), and is held to the same rule.
export function routeModel(plan: Pick<WorkspaceModelPlan, 'catalog' | 'settings'>, requested: unknown): ServedModel {
    const entry = plan.catalog.find(candidate => candidate.id === requested) ?? tierEntry(plan.catalog, rerunTierOf(requested))
    if (!entry || !allowedEntries(plan).includes(entry)) return { refused: 'not_allowed' }
    return { entry }
}

function tierEntry(catalog: CatalogEntry[], tier: RerunTier): CatalogEntry | undefined {
    return catalog.find(entry => entry.tier === tier)
}

// The OpenRouter model behind an entry: the one the organization named, else Rerun's for its tier.
export function upstreamModelOf(entry: CatalogEntry, rerunModels: Record<RerunTier, string>): string {
    return entry.model ?? rerunModels[entry.tier ?? 'balanced']
}

export function isModelAllowed(plan: Pick<WorkspaceModelPlan, 'catalog' | 'settings'>, model: string): boolean {
    return allowedEntries(plan).some(entry => entry.id === model)
}
