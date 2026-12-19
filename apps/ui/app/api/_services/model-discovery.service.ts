import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'
import { fetchOpenRouterList } from '@/lib/ai/openrouter-models'
import { aiModelKey, planDiscovery, readModelsDev, readOpenRouter, type AiModelRow, type DiscoveryPlan, type Listings } from '@/lib/engine/model-discovery'
import { selectAll } from '@/supabase/supabase-helpers'

const MODELS_DEV_URL = 'https://models.dev/api.json'

const AI_MODEL_COLUMNS = [
    'provider',
    'model_id',
    'name',
    'context_window',
    'input_price_per_million',
    'output_price_per_million',
    'source',
    'baseline',
    'first_seen_at',
    'last_seen_at',
    'missing_runs',
    'retired_at',
    'successor_id',
    'retirement_reported_at',
] as const

async function fetchJson(url: string): Promise<unknown | null> {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null)
    return res?.ok ? res.json().catch(() => null) : null
}

// Both catalogues at once; one that does not answer is null, and counts nothing missing that day.
async function readListings(): Promise<Listings> {
    const [modelsDev, openRouter] = await Promise.all([fetchJson(MODELS_DEV_URL), fetchOpenRouterList()])
    return { modelsDev: modelsDev ? readModelsDev(modelsDev) : null, openRouter: openRouter ? readOpenRouter(openRouter) : null }
}

export async function readAiModels(supabase: SupabaseClient<Database>): Promise<AiModelRow[]> {
    const { data, error } = await selectAll(supabase, 'ai_models', AI_MODEL_COLUMNS, {})
    if (error) throw new Error(`ai_models: ${error.message}`)
    return data ?? []
}

const UPSERT_BATCH = 500

export async function writeAiModels(supabase: SupabaseClient<Database>, rows: DiscoveryPlan['upserts']): Promise<void> {
    for (let i = 0; i < rows.length; i += UPSERT_BATCH) {
        const { error } = await supabase.from('ai_models').upsert<Database['public']['Tables']['ai_models']['Insert']>(rows.slice(i, i + UPSERT_BATCH), { onConflict: 'provider,model_id' })
        if (error) throw new Error(`ai_models: ${error.message}`)
    }
}

// One daily run: read the catalogues, write what changed, say what is new and what retired.
export async function runModelDiscovery(supabase: SupabaseClient<Database>, listings?: Listings): Promise<DiscoveryPlan & { added: number }> {
    const [existing, read] = await Promise.all([readAiModels(supabase), listings ? Promise.resolve(listings) : readListings()])
    const plan = planDiscovery(existing, read)
    await writeAiModels(supabase, plan.upserts)
    const known = new Set(existing.map(row => aiModelKey(row.provider, row.model_id)))
    const added = plan.upserts.filter(row => !known.has(aiModelKey(row.provider, row.model_id)) && !row.baseline).length
    return { ...plan, added }
}
