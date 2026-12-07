import type { CatalogEntry, OpenRouterModel, RerunTier } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import { slugify } from '@/lib/slugify'

// OpenRouter names a model after its vendor ("Anthropic: Claude Sonnet 4.5"): the catalogue keeps the model's own name.
export function modelDisplayName(model: OpenRouterModel): string {
    return model.name.replace(/^[^:]+:\s*/, '')
}

export function catalogEntryOf(model: OpenRouterModel, entries: CatalogEntry[]): CatalogEntry {
    const name = modelDisplayName(model)
    const base = slugify(name, { maxLength: 40 }) || 'model'
    const taken = new Set(entries.map(entry => entry.id))
    let id = base
    for (let index = 2; taken.has(id); index++) id = `${base}-${index}`
    return { id, name, model: model.id, description: null, contextLength: model.contextLength, tier: null }
}

// The OpenRouter model behind an entry, Rerun's own for a tier the organization left alone.
export function modelOfEntry(entry: CatalogEntry, rerunModels: Record<RerunTier, string>): string {
    return entry.model ?? rerunModels[entry.tier ?? 'balanced']
}

// The name and the line of an entry as a reader sees them: a tier the organization did not rename keeps
// Rerun's, in the reader's language.
export function useEntryText() {
    const t = useTranslations('organization.models.tiers')
    return (entry: CatalogEntry) => ({
        name: entry.name ?? (entry.tier ? t(entry.tier) : entry.id),
        description: entry.description ?? (entry.tier ? t(`descriptions.${entry.tier}`) : ''),
    })
}
