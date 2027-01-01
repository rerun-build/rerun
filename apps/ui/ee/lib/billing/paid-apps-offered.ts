import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { organizationAppsGiven } from '@/lib/apps/organization-apps'
import { isTeamsConfigured } from '@/lib/apps/teams/config'
import { APP_SLUGS, COWORKER_APP_SLUGS, type AppSlug } from '@/lib/apps/types'
import { isAppSlug } from '@rerun/cloud/apps'
import { arePaidAppsOffered, isOrganizationPlan } from './plans'

// Every coworker joins Teams through one Microsoft app, whose sign-in page names Rerun.
const WHITE_LABEL_COWORKER_APPS = COWORKER_APP_SLUGS.filter(slug => slug !== 'teams')

// The apps a workspace is offered: Slack, Teams and Telegram, the sold ones on a plan that sells them. A
// workspace an organization runs has no Teams, and of the sold ones those its organization gave it accounts
// of. None this install cannot run: Teams takes a Microsoft side of its own.
export async function paidAppsOffered(supabase: SupabaseClient<Database>, workspace: { id: number; plan: string | null } | null | undefined): Promise<AppSlug[]> {
    const offered = workspace && isOrganizationPlan(workspace) ? [...(await organizationAppsGiven(supabase, workspace.id)), ...WHITE_LABEL_COWORKER_APPS] : arePaidAppsOffered(workspace) ? APP_SLUGS : COWORKER_APP_SLUGS
    return offered.filter(slug => isAppSlug(slug) && (slug !== 'teams' || isTeamsConfigured()))
}
