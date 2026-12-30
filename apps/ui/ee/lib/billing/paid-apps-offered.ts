import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { organizationAppsGiven } from '@/lib/apps/organization-apps'
import { APP_SLUGS, COWORKER_APP_SLUGS, type AppSlug } from '@/lib/apps/types'
import { isAppSlug } from '@rerun/cloud/apps'
import { arePaidAppsOffered, isOrganizationPlan } from './plans'

// The apps a workspace is offered: Slack and Telegram everywhere, the sold ones on a plan that sells
// them, and for a workspace an organization runs, the sold ones its organization gave it accounts of.
// None this install cannot run.
export async function paidAppsOffered(supabase: SupabaseClient<Database>, workspace: { id: number; plan: string | null } | null | undefined): Promise<AppSlug[]> {
    const offered = workspace && isOrganizationPlan(workspace) ? [...(await organizationAppsGiven(supabase, workspace.id)), ...COWORKER_APP_SLUGS] : arePaidAppsOffered(workspace) ? APP_SLUGS : COWORKER_APP_SLUGS
    return offered.filter(isAppSlug)
}
