import 'server-only'

import { serviceManifestSchema, type ServiceManifest } from '@/lib/services/manifest'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll } from '@/supabase/supabase-helpers'

const COLUMNS = ['slug', 'name', 'icon', 'category', 'summary', 'manifest', 'featured_rank', 'can', 'summary_i18n', 'can_i18n'] as const

// The catalog is the same for every workspace and changes when a service is added or edited: that shows
// up within this delay.
const TTL_MS = 5 * 60_000

async function readCatalogRows() {
    const { data, error } = await selectAll(createServiceRoleClient(), 'services', COLUMNS, { enabled: true }, { column: 'name' })
    if (error) throw error
    return (data ?? []).map(row => {
        const parsed = serviceManifestSchema.safeParse(row.manifest)
        const manifest: ServiceManifest | null = parsed.success ? parsed.data : null
        return { ...row, manifest }
    })
}

export type CatalogRow = Awaited<ReturnType<typeof readCatalogRows>>[number]

let kept: { rows: Promise<CatalogRow[]>; readAt: number } | null = null

// The services offered, by name, kept in memory: every opening of a Vault used to read the whole table
// twice, manifests and translations included. Readers never change a row, they share it.
export function catalogRows(): Promise<CatalogRow[]> {
    if (kept && Date.now() - kept.readAt < TTL_MS) return kept.rows
    const read = { rows: readCatalogRows(), readAt: Date.now() }
    kept = read
    read.rows.catch(() => {
        if (kept === read) kept = null
    })
    return read.rows
}
