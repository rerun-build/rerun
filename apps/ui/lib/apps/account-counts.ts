import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { selectMany } from '@/supabase/supabase-helpers'
import { SLOT_HOLDING_STATUSES, type AppSlug } from './types'

export type AppAccountCounts = Partial<Record<AppSlug, number>>

// How many accounts each app holds, for the Apps section of the workspace menu: the accounts that hold
// a slot, the one still signing in aside, as the app's own dialog counts them (getAppsOverview). Read by
// the dashboard layout with the page, for the apps the workspace can see.
export async function readAppAccountCounts(supabase: SupabaseClient<Database>, workspaceId: number, slugs: readonly AppSlug[]): Promise<AppAccountCounts> {
    if (slugs.length === 0) return {}
    const { data, error } = await selectMany(supabase, 'app_connections', ['app_slug', 'status'] as const, { workspace_id: workspaceId, app_slug: [...slugs], status: [...SLOT_HOLDING_STATUSES] })
    if (error) throw new Error(`[apps] could not count the accounts of workspace ${workspaceId}: ${error.message}`)
    const counts: AppAccountCounts = {}
    for (const row of data ?? []) {
        const slug = slugs.find(candidate => candidate === row.app_slug)
        if (slug && row.status !== 'connecting') counts[slug] = (counts[slug] ?? 0) + 1
    }
    return counts
}
