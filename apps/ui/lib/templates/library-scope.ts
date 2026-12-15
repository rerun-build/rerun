import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'

import type { TemplateStatus } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { workspaceFeaturesOf } from '@/lib/workspace/features.server'
import { getSessionWorkspace } from '@/supabase/session/getServerSession'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

import { LIBRARY_COLUMNS, type LibraryRow } from './library'

import { ORGANIZATION_REACH_COLUMNS, templateReaches, type OrganizationReachRow, type TemplateViewer } from './organization-reach'

// What a workspace finds in the library: Rerun's templates unless its organization switched them off,
// and the organization's own templates offered to it. The organization's team sees everything of its
// organization, as everywhere else.
export type LibraryScope = TemplateViewer & { rerunTemplates: boolean }

// A visitor with no workspace: Rerun's templates only.
export const OUTSIDE_SCOPE: LibraryScope = { workspaceId: 0, organizationId: null, organizationStaff: false, rerunTemplates: true }

// Of the team: staff in a client's workspace, or a member of the organization in one of its own.
export async function libraryScopeOf(supabase: SupabaseClient<Database>, viewer: { workspaceId: number; organizationStaff?: boolean; userId?: string | null }): Promise<LibraryScope> {
    const { data: workspace } = await selectMaybeSingle(supabase, 'workspaces', ['organization_id'] as const, { id: viewer.workspaceId })
    const organizationId = workspace?.organization_id ?? null
    const organizationStaff = !!organizationId && (!!viewer.organizationStaff || (!!viewer.userId && !!(await selectMaybeSingle(supabase, 'organization_members', ['user_id'] as const, { organization_id: organizationId, user_id: viewer.userId })).data))
    const rerunTemplates = !organizationId || organizationStaff || (await workspaceFeaturesOf(viewer.workspaceId)).rerunTemplates
    return { workspaceId: viewer.workspaceId, organizationId, organizationStaff, rerunTemplates }
}

export function isInLibraryScope(row: OrganizationReachRow, scope: LibraryScope): boolean {
    return row.organization_id ? templateReaches(row, scope) : scope.rerunTemplates
}

type TemplateRow = Database['public']['Tables']['templates']['Row']
type ReachColumn = (typeof ORGANIZATION_REACH_COLUMNS)[number]

// Being a Rerun admin only widens the statuses read: `unlisted` and `draft` are never public.
export function libraryStatusesFor(isAdmin: boolean): TemplateStatus[] {
    return isAdmin ? ['published', 'unlisted', 'draft'] : ['published']
}

// The organization's templates this scope reaches, with `columns` and the reach.
export async function organizationTemplatesInScope<K extends keyof TemplateRow>(supabase: SupabaseClient<Database>, scope: LibraryScope, columns: readonly K[]): Promise<Pick<TemplateRow, K | ReachColumn>[]> {
    if (!scope.organizationId) return []
    const { data } = await selectMany(supabase, 'templates', [...new Set<keyof TemplateRow>([...columns, ...ORGANIZATION_REACH_COLUMNS])], { organization_id: scope.organizationId }, { column: 'title' })
    return ((data ?? []) as unknown as Pick<TemplateRow, K | ReachColumn>[]).filter(row => templateReaches(row, scope))
}

// The signed-in person's scope, or a visitor's.
export async function sessionLibraryScope(supabase: SupabaseClient<Database>): Promise<LibraryScope> {
    const { user, membership } = await getSessionWorkspace()
    if (!user?.workspace_id || !membership) return OUTSIDE_SCOPE
    return libraryScopeOf(supabase, { workspaceId: user.workspace_id, organizationStaff: membership.organization_staff, userId: user.id })
}

// The library this scope sees: the organization's templates offered to it first, then Rerun's listed
// ones with `statuses` (only `published` but for the Rerun team).
export async function libraryRowsInScope(supabase: SupabaseClient<Database>, scope: LibraryScope, statuses: TemplateStatus[] = ['published']): Promise<LibraryRow[]> {
    const [organization, rerun] = await Promise.all([organizationTemplatesInScope(supabase, scope, LIBRARY_COLUMNS), scope.rerunTemplates ? selectMany(supabase, 'templates', LIBRARY_COLUMNS, { status: statuses, show_in_library: true, organization_id: { isNull: true } }, { column: 'published_at', ascending: false }) : Promise.resolve({ data: [] })])
    return [...organization, ...(rerun.data ?? [])] as LibraryRow[]
}
