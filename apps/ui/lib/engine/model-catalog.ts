import type { CatalogUpdate } from '@rerun/contracts'

import { inCodeCatalog, isNewModel, isOffered, labelFromId, type AiModelRow } from './model-discovery'
import type { CatalogModel } from './models'

// What the discovery found per provider, on top of the catalogue the code writes (RER-1465): the
// models the code does not name, newest first, and the ones their provider retired.
export function buildCatalogUpdates(rows: readonly AiModelRow[], now = Date.now()): Map<string, CatalogUpdate> {
    const updates = new Map<string, CatalogUpdate>()
    const updateOf = (provider: string) => updates.get(provider) ?? updates.set(provider, { added: [], retired: [] }).get(provider)!
    const sorted = [...rows].sort((a, b) => Date.parse(b.first_seen_at) - Date.parse(a.first_seen_at))
    for (const row of sorted) {
        if (row.retired_at) {
            updateOf(row.provider).retired.push(row.model_id)
            continue
        }
        if (!isOffered(row) || inCodeCatalog(row.provider, row.model_id)) continue
        updateOf(row.provider).added.push({ id: row.model_id, label: row.name ?? labelFromId(row.model_id), contextWindow: row.context_window, isNew: isNewModel(row, now) })
    }
    return updates
}

// A catalogue as a picker offers it: the code's, without what retired, then what the discovery added.
export function withCatalogUpdate(models: CatalogModel[], update: CatalogUpdate | undefined): CatalogModel[] {
    if (!update) return models
    const retired = new Set(update.retired)
    const known = new Set(models.map(model => model.id))
    return [...models.filter(model => !retired.has(model.id)), ...update.added.filter(model => !known.has(model.id)).map(model => ({ id: model.id, label: model.label, isNew: model.isNew }))]
}

export function discoveredModel(update: CatalogUpdate | undefined, id: string) {
    return update?.added.find(model => model.id === id)
}
