import 'server-only'

import type { CatalogEntry, OpenRouterModel } from '@rerun/contracts'

import { fetchOpenRouterList } from '@/lib/ai/openrouter-models'
import { AppError } from '@/lib/i18n/action-error'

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

// The window of a model is OpenRouter's, never what a client sent: read for each model that was not there yet,
// kept as stored for the others.
export async function withContextWindows<E extends CatalogEntry>(entries: readonly E[], stored: readonly CatalogEntry[]): Promise<E[]> {
    const known = new Set(stored.flatMap(entry => (entry.model ? [entry.model] : [])))
    const windows = new Map(stored.flatMap(entry => (entry.model && entry.contextLength ? [[entry.model, entry.contextLength] as const] : [])))
    const listed = await readListedModels([...new Set(entries.flatMap(entry => (entry.model && !known.has(entry.model) ? [entry.model] : [])))])
    return entries.map(entry => (entry.model ? { ...entry, contextLength: listed.get(entry.model) ?? windows.get(entry.model) ?? null } : entry))
}
