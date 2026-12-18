import type { Json } from '@/app/api/database.types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'

export type CatalogCopy = { featuredRank: number | null; can: string; summaryI18n: Json; canI18n: Json }

// The slugs go in the query string: a whole catalog is read in slices, so its address stays short.
const SLUGS_PER_READ = 100

// What the phone's catalog adds to a service: its place among the featured apps and the sentences of
// its "Connect" sheet, with their translations. A slice that fails is logged and its apps show without them.
export async function getCatalogCopy(slugs: string[]): Promise<Map<string, CatalogCopy>> {
    const unique = [...new Set(slugs)]
    if (unique.length === 0) return new Map()
    const supabase = createServiceRoleClient()
    const slices = Array.from({ length: Math.ceil(unique.length / SLUGS_PER_READ) }, (_, at) => unique.slice(at * SLUGS_PER_READ, (at + 1) * SLUGS_PER_READ))
    const reads = await Promise.all(slices.map(slice => selectMany(supabase, 'services', ['slug', 'featured_rank', 'can', 'summary_i18n', 'can_i18n'] as const, { slug: { in: slice } })))
    const copy = new Map<string, CatalogCopy>()
    for (const { data, error } of reads) {
        if (error) console.error('[catalog] the copy of some apps could not be read', error.message)
        for (const row of data ?? []) copy.set(row.slug, { featuredRank: row.featured_rank ?? null, can: row.can ?? '', summaryI18n: row.summary_i18n ?? {}, canI18n: row.can_i18n ?? {} })
    }
    return copy
}
