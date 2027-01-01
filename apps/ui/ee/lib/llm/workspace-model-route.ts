import { RERUN_MODELS, RERUN_TIERS, rerunTierOf, type AiLevel, type CatalogEntry, type RerunTier, type WorkspaceModelSettings } from '@rerun/contracts'

// Whose key it is, for the console to say on whose page OpenRouter refused it. `keyId` null: the key of an
// organization that has not opened its AI profiles yet, kept on its own row.
export type ModelKeyHolder = { holder: 'workspace'; workspaceId: number } | { holder: 'organization'; organizationId: string; keyId: string | null }

export type PlanKey = { sealed: string; error: string | null; owner: ModelKeyHolder }

// Everything the hub needs to serve a model to one workspace of an organization, read in one go.
export type WorkspaceModelPlan = {
    organizationId: string
    // What the workspace picks from: the levels of its AI profile. Each says what pays for it, by the id of its
    // key in `keys`; null: the Rerun credit.
    catalog: AiLevel[]
    keys: Record<string, PlanKey>
    // Null: the workspace follows its profile (every level, the organization's cap).
    settings: WorkspaceModelSettings | null
    // How much its key-paid levels may spend in a month, all together.
    capMicros: number | null
}

type Offer<E extends CatalogEntry> = { catalog: E[]; settings: WorkspaceModelSettings | null }

// A list none of whose models the catalogue still holds (taken off the profile, or a key removed
// and the workspace back on the three tiers) offers the whole catalogue: a workspace is never left
// with nothing to run.
export function allowedEntries<E extends CatalogEntry>(plan: Offer<E>): E[] {
    const allowed = plan.settings?.allowed
    const kept = allowed ? plan.catalog.filter(entry => allowed.includes(entry.id)) : []
    return kept.length ? kept : plan.catalog
}

// The model new coworkers start on: the one the organization named, while it stays allowed.
export function defaultEntry<E extends CatalogEntry>(plan: Offer<E>): E | null {
    const allowed = allowedEntries(plan)
    return allowed.find(entry => entry.id === plan.settings?.defaultModel) ?? allowed.find(entry => entry.id === RERUN_MODELS.balanced) ?? allowed[0] ?? null
}

const rankOf = (tier: RerunTier) => RERUN_TIERS.indexOf(tier)

// The level that stands in for a tier the profile left out: the closest tier it kept, the lighter of two as
// close, else the level at the same place among its own (the first for Fast, the last for Smart).
export function nearestLevel<E extends CatalogEntry>(levels: readonly E[], tier: RerunTier): E | undefined {
    const tiers = levels.flatMap(entry => (entry.tier ? [{ entry, rank: rankOf(entry.tier) }] : []))
    if (!tiers.length) return levels[Math.floor((rankOf(tier) / (RERUN_TIERS.length - 1)) * (levels.length - 1))]
    return tiers.sort((a, b) => Math.abs(a.rank - rankOf(tier)) - Math.abs(b.rank - rankOf(tier)) || a.rank - b.rank)[0].entry
}

export type ServedModel<E extends CatalogEntry = AiLevel> = { entry: E } | { refused: 'not_allowed' }

// The level a box asks for by its id. An id the profile does not hold reads as a tier, as it always
// has (a box provisioned before the aliases asks under an OpenRouter id), and is held to the same rule. A tier
// the profile left out runs on the nearest level: a coworker set on it before never stops.
export function routeModel<E extends CatalogEntry>(plan: Offer<E>, requested: unknown): ServedModel<E> {
    const allowed = allowedEntries(plan)
    const tier = rerunTierOf(requested)
    const entry = plan.catalog.find(candidate => candidate.id === requested) ?? plan.catalog.find(candidate => candidate.tier === tier)
    if (entry) return allowed.includes(entry) ? { entry } : { refused: 'not_allowed' }
    const nearest = nearestLevel(allowed, tier)
    return nearest ? { entry: nearest } : { refused: 'not_allowed' }
}

// The OpenRouter model behind an entry: the one the organization named, else Rerun's for its tier.
export function upstreamModelOf(entry: CatalogEntry, rerunModels: Record<RerunTier, string>): string {
    return entry.model ?? rerunModels[entry.tier ?? 'balanced']
}

// A pin on a tier the profile left out is taken, since a call on it runs; one on any other id it does not hold is not.
export function isModelAllowed<E extends CatalogEntry>(plan: Offer<E>, model: string): boolean {
    if (allowedEntries(plan).some(entry => entry.id === model)) return true
    const tier = RERUN_TIERS.find(candidate => RERUN_MODELS[candidate] === model)
    return !!tier && !plan.catalog.some(entry => entry.tier === tier)
}

// What pays for a level: null for the Rerun credit.
export const keyOfLevel = (plan: Pick<WorkspaceModelPlan, 'keys'>, level: AiLevel): PlanKey | null => (level.keyId === null ? null : (plan.keys[level.keyId] ?? null))

// The credit pays for none of the levels the workspace is offered.
export const everyLevelOnKey = (plan: Pick<WorkspaceModelPlan, 'catalog' | 'settings'>): boolean => allowedEntries(plan).every(level => level.keyId !== null)
export const someLevelOnKey = (plan: Pick<WorkspaceModelPlan, 'catalog' | 'settings'>): boolean => allowedEntries(plan).some(level => level.keyId !== null)

// Where the organization closed the credits of a workspace whose profile spends them on some levels and a key on
// others, the levels on the credits are not offered: the ones on a key keep running.
export function withoutCreditLevels(plan: WorkspaceModelPlan): WorkspaceModelPlan {
    if (everyLevelOnKey(plan) || !someLevelOnKey(plan)) return plan
    const offered = allowedEntries(plan)
    return { ...plan, catalog: plan.catalog.filter(level => level.keyId !== null || !offered.includes(level)) }
}
