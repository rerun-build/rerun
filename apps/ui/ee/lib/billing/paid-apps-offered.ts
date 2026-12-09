import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { organizationAppsGiven } from '@/lib/apps/organization-apps'
import { APP_SLUGS, type AppSlug } from '@/lib/apps/types'
import { arePaidAppsOffered, isOrganizationPlan } from './plans'

// The paid apps a workspace is offered: every one on a plan that sells them, and for a workspace an
// organization runs, the ones its organization gave it accounts of.
export async function paidAppsOffered(supabase: SupabaseClient<Database>, workspace: { id: number; plan: string | null } | null | undefined): Promise<AppSlug[]> {
    if (workspace && isOrganizationPlan(workspace)) return organizationAppsGiven(supabase, workspace.id)
    return arePaidAppsOffered(workspace) ? [...APP_SLUGS] : []
}
