// What the daily discovery makes of the providers' public catalogues (RER-1465): which models are new,
// which ones every catalogue dropped, and where a retired model's pins go. Pure, so it is tested on
// fixtures; `model-discovery.service.ts` reads the catalogues and writes `ai_models`.
import { DAY_MS, canonicalModelId, type Provider } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import type { OpenRouterListing } from '@/lib/ai/openrouter-models'

import { ENGINE_MODEL_CATALOG, catalogFor } from './models'

export type AiModelRow = Database['public']['Tables']['ai_models']['Row']
type AiModelInsert = Database['public']['Tables']['ai_models']['Insert']
type ModelSource = 'models_dev' | 'openrouter' | 'cli'

export type Listing = {
    provider: string
    modelId: string
    name: string | null
    contextWindow: number | null
    inputPrice: number | null
    outputPrice: number | null
    source: ModelSource
    releasedAt: string | null
}

// The catalogues one run read. Null is a catalogue that did not answer: nothing it lists is counted
// missing that day.
export type Listings = { modelsDev: Listing[] | null; openRouter: Listing[] | null }

type Retirement = { provider: Provider; from: string; to: string }

// A model gone from every catalogue it is read from this many runs in a row is retired.
export const RETIRE_AFTER_MISSING_RUNS = 3
// More models of one provider leaving at once is a catalogue gone wrong, not a retirement.
const OUTAGE_RETIREMENTS = 3
// A model an outage held back that is still missing after two weeks has really gone: it retires then.
export const OUTAGE_HOLD_RUNS = 14
// How long a discovered model wears its "New" badge.
const NEW_MODEL_DAYS = 14

const MODELS_DEV_PROVIDERS = ['anthropic', 'openai', 'google'] as const

const numberOr = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null)
const stringOr = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)

type ModelsDevModel = {
    id?: unknown
    name?: unknown
    tool_call?: unknown
    status?: unknown
    release_date?: unknown
    modalities?: { output?: unknown }
    limit?: { context?: unknown; input?: unknown }
    cost?: { input?: unknown; output?: unknown }
}

// The models a coworker can run: they call tools and answer in text. One models.dev marks deprecated
// is read as gone.
export function readModelsDev(json: unknown): Listing[] {
    const catalog = (json ?? {}) as Record<string, { models?: Record<string, ModelsDevModel> }>
    return MODELS_DEV_PROVIDERS.flatMap(provider =>
        Object.values(catalog[provider]?.models ?? {}).flatMap(model => {
            const id = stringOr(model.id)
            const outputs = Array.isArray(model.modalities?.output) ? model.modalities.output : []
            if (!id || model.tool_call !== true || !outputs.includes('text') || model.status === 'deprecated') return []
            // OpenAI's `input` is what a request may hold, the figure its API refuses past.
            const window = numberOr(model.limit?.input) ?? numberOr(model.limit?.context)
            return [{ provider, modelId: id, name: stringOr(model.name), contextWindow: window, inputPrice: numberOr(model.cost?.input), outputPrice: numberOr(model.cost?.output), source: 'models_dev' as const, releasedAt: stringOr(model.release_date) }]
        }),
    )
}

// The authors the curated OpenRouter list already offers: OpenRouter lists hundreds of models a day,
// and a picker of every one of them is no picker.
const OPENROUTER_AUTHORS = new Set(ENGINE_MODEL_CATALOG.find(entry => entry.provider === 'openrouter')!.models.map(model => model.id.split('/')[0]))

const perMillion = (value: unknown) => {
    const price = typeof value === 'string' || typeof value === 'number' ? Number(value) : NaN
    return Number.isFinite(price) && price >= 0 ? Math.round(price * 1_000_000 * 10_000) / 10_000 : null
}

export function readOpenRouter(list: OpenRouterListing[]): Listing[] {
    return list.flatMap(model => {
        const id = stringOr(model.id)
        const tools = Array.isArray(model.supported_parameters) && model.supported_parameters.includes('tools')
        // `:free` and the other routing variants are the same model.
        if (!id || id.includes(':') || !tools || !OPENROUTER_AUTHORS.has(id.split('/')[0])) return []
        const name = stringOr(model.name)?.replace(/^[^:]+:\s*/, '') ?? null
        const releasedAt = typeof model.created === 'number' ? new Date(model.created * 1000).toISOString().slice(0, 10) : null
        return [{ provider: 'openrouter', modelId: id, name, contextWindow: numberOr(model.context_length), inputPrice: perMillion(model.pricing?.prompt), outputPrice: perMillion(model.pricing?.completion), source: 'openrouter' as const, releasedAt }]
    })
}

// The OpenRouter ids an API model is also sold under: `claude-opus-5-5` is `anthropic/claude-opus-5.5`.
function openRouterTwins(provider: string, modelId: string): string[] {
    if (!(MODELS_DEV_PROVIDERS as readonly string[]).includes(provider)) return []
    return [...new Set([modelId, modelId.replace(/-(\d+)-(\d+)$/, '-$1.$2')])].map(id => `${provider}/${id}`)
}

// A line of models: the id with every version in it written `#` (`gpt-6.1-sol` and `gpt-6-sol` are
// `gpt-#-sol`), else the id up to its first version (`gemini-`).
const familyOf = (modelId: string) => modelId.replace(/\d+([.-]\d+)*/g, '#')
const stemOf = (modelId: string) => modelId.split(/\d/)[0]

const versionKey = (modelId: string) => (modelId.match(/\d+/g) ?? []).map(Number)
function newerFirst(a: Listing, b: Listing): number {
    if (a.releasedAt && b.releasedAt && a.releasedAt !== b.releasedAt) return a.releasedAt < b.releasedAt ? 1 : -1
    const [left, right] = [versionKey(a.modelId), versionKey(b.modelId)]
    for (let i = 0; i < Math.max(left.length, right.length); i++) if ((left[i] ?? 0) !== (right[i] ?? 0)) return (right[i] ?? 0) - (left[i] ?? 0)
    return 0
}

// Where the pins of a retired model go: the successor the team wrote (`PROVIDER_MODEL_ALIAS`), else the
// newest model of the same line still listed, else of the same stem, else the provider's first model.
export function successorOf(provider: string, modelId: string, present: Listing[]): string | null {
    const written = canonicalModelId(modelId, provider as Provider)
    if (written !== modelId) return written
    const listed = present.filter(listing => listing.provider === provider && listing.modelId !== modelId)
    const byLine = listed.filter(listing => familyOf(listing.modelId) === familyOf(modelId))
    const byStem = listed.filter(listing => stemOf(listing.modelId) === stemOf(modelId))
    const pick = [byLine, byStem].map(group => [...group].sort(newerFirst)[0]).find(Boolean)
    if (pick) return pick.modelId
    const curated = ENGINE_MODEL_CATALOG.find(entry => entry.provider === provider)?.models.find(model => listed.some(listing => listing.modelId === model.id))
    return curated?.id ?? null
}

// One model of one provider, as the maps of the discovery and the sweep key it.
export const aiModelKey = (provider: string, modelId: string) => `${provider}\n${modelId}`

// The catalogue a model was first read in: models.dev and a CLI per provider, OpenRouter per author. The
// first models of a group are its starting point, never new, whenever the group is first read: a
// catalogue that did not answer the first run, an author or a provider the code takes on later.
export const baselineGroupOf = (source: string, provider: string, modelId: string) => (source === 'openrouter' ? `openrouter:${modelId.split('/')[0]}` : `${source}:${provider}`)

export type DiscoveryPlan = { upserts: AiModelInsert[]; retirements: Retirement[]; outages: string[] }

// What one run writes. A model is counted missing only from the catalogues that answered, and an API
// model only once both models.dev and OpenRouter lost it.
export function planDiscovery(existing: readonly AiModelRow[], listings: Listings, now = new Date()): DiscoveryPlan {
    const at = now.toISOString()
    const knownGroups = new Set(existing.map(row => baselineGroupOf(row.source, row.provider, row.model_id)))
    const present = [...(listings.modelsDev ?? []), ...(listings.openRouter ?? [])]
    const presentKeys = new Set(present.map(listing => aiModelKey(listing.provider, listing.modelId)))
    const known = new Map(existing.map(row => [aiModelKey(row.provider, row.model_id), row]))
    const upserts: AiModelInsert[] = []

    for (const listing of present) {
        const row = known.get(aiModelKey(listing.provider, listing.modelId))
        const figures = { name: listing.name, context_window: listing.contextWindow, input_price_per_million: listing.inputPrice, output_price_per_million: listing.outputPrice }
        const baseline = !knownGroups.has(baselineGroupOf(listing.source, listing.provider, listing.modelId))
        if (!row) upserts.push({ provider: listing.provider, model_id: listing.modelId, ...figures, source: listing.source, baseline, first_seen_at: at, last_seen_at: at, missing_runs: 0 })
        // Back in a catalogue it had left: never retired on the strength of the missing runs before.
        else if (!row.retired_at) upserts.push({ ...row, ...figures, last_seen_at: at, missing_runs: 0 })
    }

    const answered = (row: AiModelRow) => {
        if (row.source === 'models_dev') return listings.modelsDev !== null && listings.openRouter !== null
        if (row.source === 'openrouter') return listings.openRouter !== null
        return false
    }
    const stillSold = (row: AiModelRow) => row.source === 'models_dev' && openRouterTwins(row.provider, row.model_id).some(id => presentKeys.has(aiModelKey('openrouter', id)))

    // Only the models reaching the threshold today can make an outage, so one is told once.
    const leaving = new Map<string, AiModelRow[]>()
    const heldTooLong: AiModelRow[] = []
    for (const row of existing) {
        if (row.retired_at || presentKeys.has(aiModelKey(row.provider, row.model_id)) || !answered(row)) continue
        if (stillSold(row)) {
            upserts.push({ ...row, missing_runs: 0 })
            continue
        }
        const missing = row.missing_runs + 1
        const counted = { ...row, missing_runs: missing }
        if (missing < RETIRE_AFTER_MISSING_RUNS) upserts.push(counted)
        else if (missing === RETIRE_AFTER_MISSING_RUNS) leaving.set(row.provider, [...(leaving.get(row.provider) ?? []), counted])
        // Past the threshold, a model an outage held back: it goes on counting, apart from today's.
        else if (missing < OUTAGE_HOLD_RUNS) upserts.push(counted)
        else heldTooLong.push(counted)
    }

    const retirements: Retirement[] = []
    const outages: string[] = []
    const retire = (row: AiModelRow) => {
        const to = successorOf(row.provider, row.model_id, present)
        upserts.push({ ...row, retired_at: at, successor_id: to })
        if (to) retirements.push({ provider: row.provider as Provider, from: row.model_id, to })
    }
    for (const [provider, rows] of leaving) {
        if (rows.length > OUTAGE_RETIREMENTS) {
            outages.push(provider)
            for (const row of rows) upserts.push(row)
            continue
        }
        rows.forEach(retire)
    }
    heldTooLong.forEach(retire)
    return { upserts, retirements, outages }
}

// A model the hand-written catalogue of the code already names: the discovery adds nothing for it.
export function inCodeCatalog(provider: string, modelId: string): boolean {
    return catalogFor(provider).models.some(model => model.id === modelId)
}

// A model the code does not name, offered as discovered: never the baseline, never retired.
export function isOffered(row: Pick<AiModelRow, 'baseline' | 'retired_at'>): boolean {
    return !row.baseline && !row.retired_at
}

export function isNewModel(row: Pick<AiModelRow, 'first_seen_at'>, now = Date.now()): boolean {
    return now - Date.parse(row.first_seen_at) < NEW_MODEL_DAYS * DAY_MS
}

// A label for an id no catalogue named: `gpt-7-nova` reads "Gpt 7 Nova".
export function labelFromId(modelId: string): string {
    const bare = modelId.split('/').pop()!
    return bare
        .split(/[-_]/)
        .filter(Boolean)
        .map(word => (/^\d/.test(word) ? word : word[0]!.toUpperCase() + word.slice(1)))
        .join(' ')
}
