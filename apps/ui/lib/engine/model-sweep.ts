// What the daily sweep changes on one box (RER-1465), pure so it is tested apart from the fleet.
import { DEFAULT_CONNECTION_MODELS, RERUN_CONNECTION_ID, type ConnectionSummary, type ModelChoice, type ModelRetirement, type Provider, type UpdateConnectionInput } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'

import { aiModelKey, baselineGroupOf, inCodeCatalog, isOffered, type AiModelRow } from './model-discovery'

type AiModelInsert = Database['public']['Tables']['ai_models']['Insert']
export type CodeModelRow = Database['public']['Tables']['code_models']['Row']

// The providers whose catalogue the discovery reads, and the subscriptions whose CLI lists models for
// an account. Rerun, OpenCode and the custom endpoints read their own live catalogues.
const SWEPT_PROVIDERS = new Set<Provider>(['anthropic', 'openai', 'google', 'openrouter', 'claude', 'codex', 'kimi', 'antigravity', 'grok'])
const CLI_LISTED = new Set(['claude', 'codex', 'kimi', 'antigravity', 'grok'])

// The ids a new connection of each swept provider is given (RER-1632) that the table has not dated yet. A
// provider read for the first time is its starting point: what the code named before is never switched
// on by the sweep. One the discovery already offered keeps the day it was discovered: the sweep switched
// it on then, and one a member switched off since stays off.
export function codeSeenRows(rows: readonly Pick<CodeModelRow, 'provider' | 'model_id'>[], discovered: readonly Pick<AiModelRow, 'provider' | 'model_id' | 'baseline' | 'first_seen_at'>[], at: string): CodeModelRow[] {
    const known = new Set(rows.map(row => aiModelKey(row.provider, row.model_id)))
    const knownProviders = new Set(rows.map(row => row.provider))
    const offeredSince = new Map(discovered.filter(row => !row.baseline).map(row => [aiModelKey(row.provider, row.model_id), row.first_seen_at]))
    const datedAt = (provider: string, id: string) => {
        const since = offeredSince.get(aiModelKey(provider, id))
        return since && Date.parse(since) < Date.parse(at) ? since : at
    }
    return [...SWEPT_PROVIDERS].flatMap(provider =>
        [...new Set(DEFAULT_CONNECTION_MODELS[provider])]
            .filter(id => !known.has(aiModelKey(provider, id)))
            .map(id => (knownProviders.has(provider) ? { provider, model_id: id, baseline: false, first_seen_at: datedAt(provider, id) } : { provider, model_id: id, baseline: true, first_seen_at: at })),
    )
}

// The models a release added to the code since the connection was created and last swept, and still
// there, in the code's order. One a member switched off after the sweep that added it is never switched
// back on, and a connection created after it was given it: missing there, it was switched off. Known
// limit: a Kimi or Google AI connection signed in on a machine whose engine is older than the hub was
// given that engine's list, and never gets a model dated before it.
function codeModelsFor(connection: Pick<ConnectionSummary, 'provider' | 'createdAt' | 'catalogSyncedAt'>, codeRows: readonly CodeModelRow[], rows: readonly AiModelRow[], held: ReadonlySet<string>): string[] {
    const retired = new Set(rows.filter(row => row.provider === connection.provider && row.retired_at).map(row => row.model_id))
    const since = Math.max(Date.parse(connection.createdAt), connection.catalogSyncedAt ? Date.parse(connection.catalogSyncedAt) : -Infinity)
    const order = DEFAULT_CONNECTION_MODELS[connection.provider]
    return codeRows
        .filter(row => row.provider === connection.provider && !row.baseline && order.includes(row.model_id) && Date.parse(row.first_seen_at) > since && !held.has(row.model_id) && !retired.has(row.model_id))
        .map(row => row.model_id)
        .sort((a, b) => order.indexOf(a) - order.indexOf(b))
}

// The models discovered since the connection was last swept join it, switched on, with their windows,
// and so do the ones a release added to the code; one a member switched off after that is never
// switched back on. Null when nothing changes.
export function catalogPatchFor(connection: Pick<ConnectionSummary, 'id' | 'provider' | 'models' | 'extraModels' | 'modelWindows' | 'catalogSyncedAt' | 'createdAt'>, rows: readonly AiModelRow[], bootstrapAt: string, now: string, codeRows: readonly CodeModelRow[] = []): UpdateConnectionInput | null {
    if (connection.id === RERUN_CONNECTION_ID || !SWEPT_PROVIDERS.has(connection.provider)) return null
    const ofProvider = rows.filter(row => row.provider === connection.provider && !row.retired_at && !inCodeCatalog(row.provider, row.model_id))
    const offered = ofProvider.filter(isOffered)
    const since = Date.parse(connection.catalogSyncedAt ?? bootstrapAt)
    const held = new Set([...connection.models, ...connection.extraModels])
    // A model first seen in the very sweep that last synced the connection was not in its rows yet.
    const discovered = offered.filter(row => Date.parse(row.first_seen_at) >= since && !held.has(row.model_id)).map(row => row.model_id)
    const added = [...new Set([...discovered, ...codeModelsFor(connection, codeRows, rows, held)])]
    // A model known before the discovery that a member added by hand gets its window too.
    const windowed = ofProvider.filter(row => isOffered(row) || held.has(row.model_id))
    const windows = Object.fromEntries(windowed.flatMap(row => (row.context_window ? [[row.model_id, row.context_window] as const] : [])))
    const knownWindows = connection.modelWindows ?? {}
    const newWindows = Object.entries(windows).some(([id, window]) => knownWindows[id] !== window)
    if (!added.length && !newWindows && connection.catalogSyncedAt) return null
    return { models: [...connection.models, ...added], modelWindows: { ...knownWindows, ...windows }, catalogSyncedAt: now }
}

type ListedModel = { provider: string; modelId: string }

// What the subscriptions' CLIs list for the accounts of a box: the models a newer CLI brings, read once
// the release runs it.
export function cliListedModels(connections: readonly Pick<ConnectionSummary, 'provider' | 'cliModels'>[]): ListedModel[] {
    return connections.flatMap(connection => (CLI_LISTED.has(connection.provider) ? (connection.cliModels?.models ?? []).map(modelId => ({ provider: connection.provider, modelId })) : []))
}

// The rows of the models a CLI lists that the table has never seen. What the code names is kept too, as
// the starting point: the first time a provider's CLI is read, nothing it lists is new, and the first
// model a later CLI brings is.
export function cliSeenRows(listed: readonly ListedModel[], rows: readonly AiModelRow[], at: string): AiModelInsert[] {
    const known = new Set(rows.map(row => aiModelKey(row.provider, row.model_id)))
    const knownGroups = new Set(rows.map(row => baselineGroupOf(row.source, row.provider, row.model_id)))
    const unseen = new Map(listed.filter(model => !known.has(aiModelKey(model.provider, model.modelId))).map(model => [aiModelKey(model.provider, model.modelId), model]))
    return [...unseen.values()].map(model => ({
        provider: model.provider,
        model_id: model.modelId,
        source: 'cli',
        baseline: !knownGroups.has(baselineGroupOf('cli', model.provider, model.modelId)) || inCodeCatalog(model.provider, model.modelId),
        first_seen_at: at,
        last_seen_at: at,
    }))
}

// The retirements a box has anything to do with: those of the providers it holds a connection of.
export function retirementsFor(connections: readonly Pick<ConnectionSummary, 'provider'>[], retirements: readonly ModelRetirement[]): ModelRetirement[] {
    const held = new Set(connections.map(connection => connection.provider))
    return retirements.filter(retirement => held.has(retirement.provider))
}

// A member's pins at the top of the pickers, on the successor of a retired model. Null when none moves.
export function renamedModelPins(pins: readonly ModelChoice[], providerOf: (connectionId: string) => string | undefined, retirements: readonly ModelRetirement[]): ModelChoice[] | null {
    const renamed = pins.map(pin => {
        const retired = retirements.find(retirement => retirement.provider === providerOf(pin.connectionId) && retirement.from === pin.model)
        return retired ? { ...pin, model: retired.to } : pin
    })
    return renamed.some((pin, i) => pin.model !== pins[i]!.model) ? renamed : null
}
