import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { selectMany } from '@/supabase/supabase-helpers'
import { isAppSlug, ORGANIZATION_APP_SLUGS, type AppSlug } from './types'

// The apps a client workspace was given at least one account of: the only ones it sees.
export async function organizationAppsGiven(supabase: SupabaseClient<Database>, workspaceId: number): Promise<AppSlug[]> {
    const { data, error } = await selectMany(supabase, 'workspace_apps', ['app_slug'] as const, { workspace_id: workspaceId, app_slug: [...ORGANIZATION_APP_SLUGS], slots: { gt: 0 } })
    if (error) throw new Error(`[apps] could not read the apps given to workspace ${workspaceId}: ${error.message}`)
    return (data ?? []).map(row => row.app_slug).filter(isAppSlug)
}
