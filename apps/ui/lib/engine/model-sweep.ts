// What the daily sweep changes on one box (RER-1465), pure so it is tested apart from the fleet.
import { RERUN_CONNECTION_ID, type ConnectionSummary, type ModelChoice, type ModelRetirement, type UpdateConnectionInput } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'

import { aiModelKey, baselineGroupOf, inCodeCatalog, isOffered, type AiModelRow } from './model-discovery'

type AiModelInsert = Database['public']['Tables']['ai_models']['Insert']

// The providers whose catalogue the discovery reads, and the subscriptions whose CLI lists models for
// an account. Rerun, OpenCode and the custom endpoints read their own live catalogues.
const SWEPT_PROVIDERS = new Set(['anthropic', 'openai', 'google', 'openrouter', 'claude', 'codex', 'kimi', 'antigravity', 'grok'])
const CLI_LISTED = new Set(['claude', 'codex', 'kimi', 'antigravity', 'grok'])

// The models discovered since the connection was last swept join it, switched on, with their windows;
// one a member switched off after that is never switched back on. Null when nothing changes.
export function catalogPatchFor(connection: Pick<ConnectionSummary, 'id' | 'provider' | 'models' | 'extraModels' | 'modelWindows' | 'catalogSyncedAt'>, rows: readonly AiModelRow[], bootstrapAt: string, now: string): UpdateConnectionInput | null {
    if (connection.id === RERUN_CONNECTION_ID || !SWEPT_PROVIDERS.has(connection.provider)) return null
    const ofProvider = rows.filter(row => row.provider === connection.provider && !row.retired_at && !inCodeCatalog(row.provider, row.model_id))
    const offered = ofProvider.filter(isOffered)
    const since = Date.parse(connection.catalogSyncedAt ?? bootstrapAt)
    const held = new Set([...connection.models, ...connection.extraModels])
    // A model first seen in the very sweep that last synced the connection was not in its rows yet.
    const added = offered.filter(row => Date.parse(row.first_seen_at) >= since && !held.has(row.model_id)).map(row => row.model_id)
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
