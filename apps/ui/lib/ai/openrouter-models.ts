import { openRouterApiBase } from '@rerun/contracts'

const OPENROUTER_MODELS_URL = `${openRouterApiBase()}/models`

export type OpenRouterListing = {
    id?: unknown
    name?: unknown
    context_length?: unknown
    pricing?: { prompt?: unknown; completion?: unknown }
    supported_parameters?: unknown
    created?: unknown
}

// OpenRouter's public list, no key needed. Null when it does not answer, or answers part of its list:
// a partial list would read as models gone.
export async function fetchOpenRouterList(): Promise<OpenRouterListing[] | null> {
    const res = await fetch(OPENROUTER_MODELS_URL, { signal: AbortSignal.timeout(15_000) }).catch(() => null)
    const list = res?.ok ? ((await res.json().catch(() => null)) as { data?: OpenRouterListing[]; total_count?: unknown } | null) : null
    if (!Array.isArray(list?.data) || (typeof list.total_count === 'number' && list.total_count !== list.data.length)) return null
    return list.data
}
