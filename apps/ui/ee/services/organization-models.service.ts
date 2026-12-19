import 'server-only'

import { catalogEntryOfInput, openRouterApiBase, effectiveAiData, normalizeCatalog, readOrganizationAiData, organizationModelTiersSchema, readCatalog, tiersOfCatalog, updateOrganizationModelsSchema, type CatalogEntry, type OpenRouterModel, type OrganizationModels, type OrganizationModelTiers, type RerunTier, type UpdateOrganizationModels } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { MICROS_PER_USD } from '@/ee/lib/billing/plans'
import { assertKeyReachesRegion } from '@/lib/ai/region-models'
import { createSealer } from '@/lib/crypto/seal'
import { AppError } from '@/lib/i18n/action-error'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { toJson } from '@rerun/db/json'

import type { OrganizationContext } from './organization-context.service'

// Opened by the hub alone, each time it calls a model for one of the organization's workspaces. A
// workspace's own key is sealed the same way.
export const organizationModelKeySealer = createSealer({ info: 'rerun organization model key', keyEnv: 'ORGANIZATION_MODEL_KEY_SEAL_KEY' })

const OPENROUTER_KEY_URL = `${openRouterApiBase()}/key`
const OPENROUTER_MODELS_URL = `${openRouterApiBase()}/models`

const MODEL_COLUMNS = ['model_source', 'model_key_hint', 'model_key_error', 'model_tiers', 'model_catalog', 'model_monthly_cap_micros'] as const

type ModelRow = Pick<Database['public']['Tables']['organizations']['Row'], (typeof MODEL_COLUMNS)[number]>

export function tiersOf(value: unknown): OrganizationModelTiers {
    const parsed = organizationModelTiersSchema.safeParse(value ?? {})
    return parsed.success ? parsed.data : {}
}

// The catalogue as stored, or, for an organization that never saved one, its three tiers as `model_tiers` sets them.
export function catalogOfRow(row: Pick<ModelRow, 'model_catalog' | 'model_tiers'>): CatalogEntry[] {
    return readCatalog(row.model_catalog, tiersOf(row.model_tiers))
}

function modelsOf(row: ModelRow): OrganizationModels {
    const catalog = catalogOfRow(row)
    return {
        source: row.model_source === 'own_key' ? 'own_key' : 'rerun_credit',
        keyHint: row.model_key_hint,
        keyError: row.model_key_error,
        tiers: tiersOfCatalog(catalog),
        catalog,
        monthlyCapUsd: row.model_monthly_cap_micros === null ? null : row.model_monthly_cap_micros / MICROS_PER_USD,
    }
}

export async function loadOrganizationModels(ctx: OrganizationContext): Promise<OrganizationModels> {
    const { data, error } = await selectMaybeSingle(ctx.supabase, 'organizations', MODEL_COLUMNS, { id: ctx.organization.id })
    if (error || !data) throw new Error(error?.message ?? 'organization not found')
    return modelsOf(data)
}

// A key pasted while the organization's workspaces run on a regional route must reach it: only the keys
// of an OpenRouter Business account do. Every route a workspace it would pay for runs on, its default's included.
async function assertKeyReachesRoute(ctx: OrganizationContext, key: string): Promise<void> {
    const [{ data: organization }, { data: workspaces, error }] = await Promise.all([
        selectMaybeSingle(ctx.supabase, 'organizations', ['ai_data'] as const, { id: ctx.organization.id }),
        selectMany(ctx.supabase, 'workspaces', ['ai_data', 'model_key_sealed'] as const, { organization_id: ctx.organization.id }),
    ])
    if (error) throw new Error(error.message)
    const paid = (workspaces ?? []).filter(workspace => !workspace.model_key_sealed).map(workspace => effectiveAiData(workspace.ai_data, organization?.ai_data).region)
    for (const region of new Set([readOrganizationAiData(organization?.ai_data).region, ...paid])) await assertKeyReachesRegion(region, key)
}

// OpenRouter answers its own key endpoint only for a key that works.
export async function assertKeyWorks(key: string): Promise<void> {
    const res = await fetch(OPENROUTER_KEY_URL, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null)
    if (!res?.ok) throw new AppError('organizationModelKeyRefused')
}

type OpenRouterListing = { id?: unknown; name?: unknown; context_length?: unknown; pricing?: { prompt?: unknown; completion?: unknown } }

async function fetchOpenRouterList(): Promise<OpenRouterListing[] | null> {
    const res = await fetch(OPENROUTER_MODELS_URL, { signal: AbortSignal.timeout(15_000) }).catch(() => null)
    const list = res?.ok ? ((await res.json().catch(() => null)) as { data?: OpenRouterListing[]; total_count?: unknown } | null) : null
    if (!Array.isArray(list?.data) || (typeof list.total_count === 'number' && list.total_count !== list.data.length)) return null
    return list.data
}

// A model OpenRouter does not list would fail every call of every workspace, with nothing on the console
// to say why. A suffix after the colon may be a way to route (`:nitro`) that the list does not carry, so
// the name before it is enough. OpenRouter not answering, or answering part of its list, refuses nothing.
// Answers the context window OpenRouter gives each model, the one the box compacts against.
async function readListedModels(models: string[]): Promise<Map<string, number>> {
    const windows = new Map<string, number>()
    if (!models.length) return windows
    const list = await fetchOpenRouterList()
    if (!list) return windows
    const listed = new Map(list.flatMap(model => (typeof model.id === 'string' ? [[model.id, typeof model.context_length === 'number' ? model.context_length : null] as const] : [])))
    for (const model of models) {
        const id = listed.has(model) ? model : model.split(':')[0]
        if (!listed.has(id)) throw new AppError('organizationModelUnknown', { model })
        const window = listed.get(id)
        if (window) windows.set(model, window)
    }
    return windows
}

const OPENROUTER_LIST_FRESH_MS = 60 * 60_000
let openRouterList: { models: OpenRouterModel[]; readAt: number } | null = null

// OpenRouter prices a token; the console a million of them, without the float's tail.
const perMillion = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? Math.round(Number(value) * 1_000_000 * 10_000) / 10_000 || 0 : 0)

// OpenRouter's whole list, for the console to pick a catalogue from. Read at most once an hour by each
// hub; empty while OpenRouter does not answer, which leaves the catalogue as it is.
export async function listOpenRouterModels(now = Date.now()): Promise<OpenRouterModel[]> {
    if (openRouterList && now - openRouterList.readAt < OPENROUTER_LIST_FRESH_MS) return openRouterList.models
    const list = await fetchOpenRouterList()
    if (!list) return openRouterList?.models ?? []
    const models = list.flatMap(model =>
        typeof model.id === 'string' && typeof model.name === 'string'
            ? [{ id: model.id, name: model.name, contextLength: typeof model.context_length === 'number' ? model.context_length : 0, inputUsdPerMillion: perMillion(model.pricing?.prompt), outputUsdPerMillion: perMillion(model.pricing?.completion) }]
            : [],
    )
    openRouterList = { models, readAt: now }
    return models
}

// The catalogue a change leads to: a new catalogue as sent, else the tiers' models set on the current one.
function nextCatalog(current: CatalogEntry[], change: UpdateOrganizationModels): CatalogEntry[] | null {
    if (change.catalog) return normalizeCatalog(change.catalog.map(catalogEntryOfInput))
    if (!change.tiers) return null
    const tiers = change.tiers
    return current.map(entry => (entry.tier && entry.tier in tiers ? { ...entry, model: tiers[entry.tier as RerunTier] ?? null } : entry))
}

// A key, its source, its catalogue and its cap: owners only, since it spends the organization's money.
export async function saveOrganizationModels(ctx: OrganizationContext, input: UpdateOrganizationModels): Promise<OrganizationModels> {
    if (ctx.role !== 'owner') throw new AuthorizationError('organizationOwnerOnly')
    if (ctx.organization.status !== 'active') throw new AuthorizationError('organizationSuspended')
    const change = updateOrganizationModelsSchema.parse(input)
    const current = await loadOrganizationModels(ctx)
    const update: Database['public']['Tables']['organizations']['Update'] = {}

    if (change.key === null) Object.assign(update, { model_key_sealed: null, model_key_hint: null, model_key_error: null, model_source: 'rerun_credit' })
    else if (change.key !== undefined) {
        await assertKeyWorks(change.key)
        await assertKeyReachesRoute(ctx, change.key)
        Object.assign(update, { model_key_sealed: organizationModelKeySealer.seal(change.key), model_key_hint: change.key.slice(-4), model_key_error: null })
    }
    const hasKey = change.key === undefined ? current.keyHint !== null : change.key !== null
    if (change.source) {
        if (change.source === 'own_key' && !hasKey) throw new AppError('organizationModelKeyMissing')
        update.model_source = change.source
    }
    const next = nextCatalog(current.catalog, change)
    if (next) {
        // The window of a model is OpenRouter's, never what a client sent: read for each model the
        // catalogue did not hold yet, kept as stored for the others.
        const known = new Set(current.catalog.flatMap(entry => (entry.model ? [entry.model] : [])))
        const stored = new Map(current.catalog.flatMap(entry => (entry.model && entry.contextLength ? [[entry.model, entry.contextLength] as const] : [])))
        const windows = await readListedModels([...new Set(next.flatMap(entry => (entry.model && !known.has(entry.model) ? [entry.model] : [])))])
        const catalog = next.map(entry => (entry.model ? { ...entry, contextLength: windows.get(entry.model) ?? stored.get(entry.model) ?? null } : entry))
        update.model_catalog = toJson(catalog)
        // What a hub deployed before the catalogue reads.
        update.model_tiers = tiersOfCatalog(catalog)
    }
    if (change.monthlyCapUsd !== undefined) update.model_monthly_cap_micros = change.monthlyCapUsd === null ? null : Math.round(change.monthlyCapUsd * MICROS_PER_USD)

    const { error } = await ctx.supabase.from('organizations').update<Database['public']['Tables']['organizations']['Update']>(update).eq('id', ctx.organization.id)
    if (error) throw new Error(error.message)
    return loadOrganizationModels(ctx)
}
