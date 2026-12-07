import { z } from 'zod'

import { RERUN_MODELS, RERUN_TIERS, type RerunTier } from './agent.js'
import { isRecord } from './record.js'

// Where the coworkers of an organization's workspaces get their models from. `rerun_credit`: the
// Rerun models, paid by the credit the organization hands out. `own_key`: the organization's own
// OpenRouter key, called by the hub for them; the credit then only pays for paid data.
export const ORGANIZATION_MODEL_SOURCES = ['rerun_credit', 'own_key'] as const
export type OrganizationModelSource = (typeof ORGANIZATION_MODEL_SOURCES)[number]

// An OpenRouter model id, `vendor/model`, with an optional `:variant`.
export const openRouterModelIdSchema = z
    .string()
    .trim()
    .max(120)
    .regex(/^[a-z0-9][\w.-]*\/[\w.:-]+$/i, 'An OpenRouter model id, like anthropic/claude-sonnet-4.5')

// The model behind each Rerun tier the coworkers already pick from. A tier left out keeps Rerun's.
export const organizationModelTiersSchema = z.object(Object.fromEntries(RERUN_TIERS.map(tier => [tier, openRouterModelIdSchema.nullable().optional()])) as Record<RerunTier, z.ZodOptional<z.ZodNullable<typeof openRouterModelIdSchema>>>)
export type OrganizationModelTiers = z.infer<typeof organizationModelTiersSchema>

export const ORGANIZATION_MODEL_CAP_MAX_USD = 100_000
export const ORGANIZATION_CATALOG_MAX = 100

const monthlyCapUsdSchema = z.number().positive().max(ORGANIZATION_MODEL_CAP_MAX_USD)

// What a coworker pins and the box sends to the hub: lowercase, so it reads well in a URL and a log.
export const catalogEntryIdSchema = z
    .string()
    .max(48)
    .regex(/^[a-z0-9][a-z0-9.-]*$/, 'Lowercase letters, digits, dots and dashes')

// One model an organization offers its workspaces. The three Rerun tiers are its first entries: they
// keep their alias as id, so the coworkers already set on one keep running. On a tier, a null name or
// description is Rerun's own, in the reader's language, and a null model is the one Rerun runs for it.
export const catalogEntrySchema = z.object({
    id: catalogEntryIdSchema,
    name: z.string().trim().min(1).max(40).nullable(),
    description: z.string().trim().max(80).nullable(),
    model: openRouterModelIdSchema.nullable(),
    contextLength: z.number().int().positive().nullable(),
    tier: z.enum(RERUN_TIERS as [RerunTier, ...RerunTier[]]).nullable(),
})
export type CatalogEntry = z.infer<typeof catalogEntrySchema>

// An entry as a client of the API sends it: the hub reads the context window off OpenRouter, and a
// tier is known by its alias.
export const catalogEntryInputSchema = catalogEntrySchema.extend({ contextLength: catalogEntrySchema.shape.contextLength.optional(), tier: catalogEntrySchema.shape.tier.optional() })
export type CatalogEntryInput = z.infer<typeof catalogEntryInputSchema>

export function catalogEntryOfInput(entry: CatalogEntryInput): CatalogEntry {
    return { ...entry, contextLength: entry.contextLength ?? null, tier: entry.tier ?? null }
}

export const RERUN_CATALOG_ENTRIES: CatalogEntry[] = RERUN_TIERS.map(tier => ({ id: RERUN_MODELS[tier], name: null, description: null, model: null, contextLength: null, tier }))

const RERUN_ALIASES = new Set<string>(Object.values(RERUN_MODELS))

// The tiers first, in their order and under their alias, then the organization's own models, each id
// once. Whatever was stored or sent, a catalogue never loses a tier: coworkers are pinned on them.
export function normalizeCatalog(entries: readonly CatalogEntry[], tiers: OrganizationModelTiers = {}): CatalogEntry[] {
    const tierEntries = RERUN_CATALOG_ENTRIES.map(base => {
        const stored = entries.find(entry => entry.tier === base.tier || entry.id === base.id)
        const model = stored ? stored.model : (tiers[base.tier!] ?? null)
        return { ...base, name: stored?.name ?? null, description: stored?.description ?? null, model, contextLength: model ? (stored?.contextLength ?? null) : null }
    })
    const seen = new Set(tierEntries.map(entry => entry.id))
    const own = entries.filter(entry => {
        if (entry.tier || RERUN_ALIASES.has(entry.id) || !entry.model || seen.has(entry.id)) return false
        seen.add(entry.id)
        return true
    })
    return [...tierEntries, ...own.map(entry => ({ ...entry, tier: null }))]
}

// A stored catalogue is read leniently: an entry that no longer parses is dropped, never the whole list.
export function readCatalog(stored: unknown, tiers: OrganizationModelTiers = {}): CatalogEntry[] {
    const entries = Array.isArray(stored)
        ? stored.flatMap(entry => {
              const parsed = catalogEntrySchema.safeParse(entry)
              return parsed.success ? [parsed.data] : []
          })
        : []
    return normalizeCatalog(entries, tiers)
}

// The tiers' models, as the organization's `model_tiers` keeps them for a hub that predates the catalogue.
export function tiersOfCatalog(catalog: readonly CatalogEntry[]): OrganizationModelTiers {
    return Object.fromEntries(catalog.flatMap(entry => (entry.tier && entry.model ? [[entry.tier, entry.model]] : [])))
}

// What a workspace picks from. Its own models need an OpenRouter key, the organization's or its own:
// on the Rerun credit, the three tiers on Rerun's models.
export function effectiveCatalog(catalog: readonly CatalogEntry[], onKey: boolean): CatalogEntry[] {
    if (onKey) return [...catalog]
    return RERUN_CATALOG_ENTRIES.map(base => ({ ...base, ...pickText(catalog.find(entry => entry.tier === base.tier)) }))
}

function pickText(entry: CatalogEntry | undefined) {
    return entry ? { name: entry.name, description: entry.description } : {}
}

export const MODEL_KEY_ERRORS = ['refused', 'out_of_funds'] as const
export type ModelKeyError = (typeof MODEL_KEY_ERRORS)[number]

export function modelKeyErrorOf(value: string | null | undefined): ModelKeyError | null {
    return MODEL_KEY_ERRORS.find(error => error === value) ?? null
}

// An OpenRouter key as the console shows it: the last 4 characters, and why OpenRouter refuses it.
export const modelKeyStateSchema = z.object({ hint: z.string().nullable(), error: z.enum(MODEL_KEY_ERRORS).nullable() })
export type ModelKeyState = z.infer<typeof modelKeyStateSchema>

// A model of OpenRouter's list, the one the catalogue is picked from.
export const openRouterModelSchema = z.object({ id: z.string(), name: z.string(), contextLength: z.number(), inputUsdPerMillion: z.number(), outputUsdPerMillion: z.number() })
export type OpenRouterModel = z.infer<typeof openRouterModelSchema>

const modelKeyInputSchema = z.string().trim().min(10).max(300)

export const organizationModelsSchema = z.object({
    source: z.enum(ORGANIZATION_MODEL_SOURCES),
    // The last 4 characters of the key, null without one. The key itself never leaves the hub.
    keyHint: z.string().nullable(),
    // Why OpenRouter refused the key on its last call, null while it works.
    keyError: z.string().nullable(),
    // The models of the tiers, as `catalog` names them: kept for the clients of the API written before it.
    tiers: organizationModelTiersSchema,
    catalog: z.array(catalogEntrySchema),
    // How much one workspace may spend on models in a calendar month, in dollars, unless it has its own
    // cap. Null: no cap.
    monthlyCapUsd: monthlyCapUsdSchema.nullable(),
})
export type OrganizationModels = z.infer<typeof organizationModelsSchema>

export const updateOrganizationModelsSchema = z.object({
    source: z.enum(ORGANIZATION_MODEL_SOURCES).optional(),
    // A new key, or null to remove it (which puts the organization back on the Rerun credit).
    key: modelKeyInputSchema.nullable().optional(),
    // The models of the tiers alone. `catalog` says the same and more; sent together, `catalog` wins.
    tiers: organizationModelTiersSchema.optional(),
    catalog: z.array(catalogEntryInputSchema).max(ORGANIZATION_CATALOG_MAX).optional(),
    monthlyCapUsd: monthlyCapUsdSchema.nullable().optional(),
})
export type UpdateOrganizationModels = z.infer<typeof updateOrganizationModelsSchema>

// What a workspace runs when it does not follow its organization. `allowed` null: every entry of the
// catalogue, including the ones added later. `defaultModel` null: Balanced while it is allowed, else the
// first allowed one.
export const workspaceModelSettingsSchema = z.object({
    allowed: z.array(catalogEntryIdSchema).max(ORGANIZATION_CATALOG_MAX).nullable(),
    defaultModel: catalogEntryIdSchema.nullable(),
    monthlyCapUsd: monthlyCapUsdSchema.nullable(),
})
export type WorkspaceModelSettings = z.infer<typeof workspaceModelSettingsSchema>

export function readWorkspaceModelSettings(stored: unknown): WorkspaceModelSettings | null {
    const models = isRecord(stored) ? stored.models : null
    const parsed = workspaceModelSettingsSchema.safeParse(models)
    return parsed.success ? parsed.data : null
}

export const workspaceModelsSchema = z.object({
    // Null: the workspace follows its organization's catalogue and cap.
    settings: workspaceModelSettingsSchema.nullable(),
    // Its own OpenRouter key, which pays for its models instead of the organization's key or credit.
    keyHint: z.string().nullable(),
    keyError: z.enum(MODEL_KEY_ERRORS).nullable(),
    // What its coworkers spent on models since the calendar month began (UTC), in dollars.
    spentThisMonthUsd: z.number(),
})
export type WorkspaceModels = z.infer<typeof workspaceModelsSchema>

export const updateWorkspaceModelsSchema = z.object({
    settings: workspaceModelSettingsSchema.nullable().optional(),
    // A new key of its own, or null to remove it.
    key: modelKeyInputSchema.nullable().optional(),
})
export type UpdateWorkspaceModels = z.infer<typeof updateWorkspaceModelsSchema>
