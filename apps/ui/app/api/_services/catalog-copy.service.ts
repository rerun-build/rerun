import type { Json } from '@/app/api/database.types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'
import { catalogRows } from './catalog-rows.service'

export type CatalogCopy = { featuredRank: number | null; can: string; summaryI18n: Json; canI18n: Json }

// The slugs go in the query string: they are read in slices, so its address stays short.
const SLUGS_PER_READ = 100

type CopyRow = { slug: string; featured_rank: number | null; can: string | null; summary_i18n: Json; can_i18n: Json }

// A service no longer offered is still installed somewhere: its copy is not in the catalog kept in memory.
async function readCopyRows(slugs: string[]): Promise<CopyRow[]> {
    const supabase = createServiceRoleClient()
    const slices = Array.from({ length: Math.ceil(slugs.length / SLUGS_PER_READ) }, (_, at) => slugs.slice(at * SLUGS_PER_READ, (at + 1) * SLUGS_PER_READ))
    const reads = await Promise.all(slices.map(slice => selectMany(supabase, 'services', ['slug', 'featured_rank', 'can', 'summary_i18n', 'can_i18n'] as const, { slug: { in: slice } })))
    return reads.flatMap(({ data, error }) => {
        if (error) console.error('[catalog] the copy of some apps could not be read', error.message)
        return data ?? []
    })
}

// What the catalog adds to a service: its place among the featured apps and the sentences of its
// "Connect" sheet, with their translations. A read that fails is logged and its apps show without them.
export async function getCatalogCopy(slugs: string[]): Promise<Map<string, CatalogCopy>> {
    if (slugs.length === 0) return new Map()
    const wanted = new Set(slugs)
    const offered = (
        await catalogRows().catch((err: unknown) => {
            console.error('[catalog] the services could not be read', err)
            return []
        })
    ).filter(row => wanted.has(row.slug))
    for (const row of offered) wanted.delete(row.slug)
    const rows: CopyRow[] = [...offered, ...(await readCopyRows([...wanted]))]
    return new Map(rows.map(row => [row.slug, { featuredRank: row.featured_rank ?? null, can: row.can ?? '', summaryI18n: row.summary_i18n ?? {}, canI18n: row.can_i18n ?? {} }]))
}
