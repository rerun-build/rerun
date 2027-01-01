import type { CatalogEntry, WorkspaceModelSettings } from '@rerun/contracts'

import { allowedEntries, defaultEntry } from '@/ee/lib/llm/workspace-model-route'

// The cap is what is typed: empty for none.
export type ModelsDraft = { allowed: string[]; defaultModel: string | null; cap: string }

const typedCap = (capUsd: number | null) => (capUsd === null ? '' : String(capUsd))

// Only the levels the catalogue still holds, as the hub reads them. Null: the client follows its profile.
export function draftOf(settings: WorkspaceModelSettings | null, catalog: CatalogEntry[]): ModelsDraft | null {
    if (!settings) return null
    return { allowed: allowedEntries({ catalog, settings }).map(({ id }) => id), defaultModel: defaultEntry({ catalog, settings })?.id ?? null, cap: typedCap(settings.monthlyCapUsd) }
}

export const startingDraft = (catalog: CatalogEntry[], defaultCapUsd: number | null): ModelsDraft => ({ allowed: catalog.map(({ id }) => id), defaultModel: defaultEntry({ catalog, settings: null })?.id ?? null, cap: typedCap(defaultCapUsd) })

// Taken out of the allowed levels, the default moves to the first one left.
export function withAllowed(draft: ModelsDraft, allowed: string[]): ModelsDraft {
    const defaultModel = draft.defaultModel && allowed.includes(draft.defaultModel) ? draft.defaultModel : (allowed[0] ?? null)
    return { ...draft, allowed, defaultModel }
}

export const capOf = ({ cap }: ModelsDraft): number | null => (cap.trim() === '' ? null : Number(cap))

export function isInvalidCap(draft: ModelsDraft): boolean {
    const cap = capOf(draft)
    return cap !== null && !(cap > 0)
}

// Every level allowed is stored as null, so the ones added later are allowed too.
export function settingsOf(draft: ModelsDraft, catalog: CatalogEntry[]): WorkspaceModelSettings {
    return { allowed: draft.allowed.length === catalog.length ? null : draft.allowed, defaultModel: draft.defaultModel, monthlyCapUsd: capOf(draft) }
}
