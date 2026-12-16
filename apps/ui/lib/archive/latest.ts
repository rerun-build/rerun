import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'
import { selectMany } from '@/supabase/supabase-helpers'

export type ArchiveRowLike = { workspace_id: number; archived_at: string | null }

/**
 * The archive each workspace is paused on: its latest completed one. A workspace paused, restored
 * and paused again keeps the older row, and that row's expiry says nothing about the current pause.
 */
export function latestCompletedArchives<T extends ArchiveRowLike>(rows: T[]): Map<number, T> {
    const latest = new Map<number, T>()
    for (const row of rows) {
        if (!row.archived_at) continue
        const known = latest.get(row.workspace_id)
        if (!known || Date.parse(row.archived_at) > Date.parse(known.archived_at as string)) latest.set(row.workspace_id, row)
    }
    return latest
}

// When the archive a paused workspace sits on is deleted for good: null while it has none, or when it
// is kept with no end (an organization's).
export async function pausedArchiveExpiry(supabase: SupabaseClient<Database>, workspaceId: number): Promise<Date | null> {
    const { data } = await selectMany(supabase, 'workspace_archives', ['workspace_id', 'archived_at', 'expires_at'] as const, { workspace_id: workspaceId, archived_at: { notNull: true } })
    const archive = latestCompletedArchives(data ?? []).get(workspaceId)
    return archive?.expires_at ? new Date(archive.expires_at) : null
}
