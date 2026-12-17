import type { PermissionKey } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'
import { ROLE_OF_MEMBERSHIP, isAdminMembership, permissionsOfMembership } from '@/lib/auth/role-permissions'
import { selectAll, selectCount, selectManyWithJoins, type Filters, type TableRow } from '@/supabase/supabase-helpers'

// Who is in a workspace, as its own people see it: oldest first, without the team of the organization
// that runs it. Anything that lists, counts, notifies or mentions members reads them here. Checking
// one person's own membership reads the row itself: staff are full members of their session.
type MemberFilters = Omit<Filters<'workspace_members'>, 'organization_staff'>

export function selectWorkspaceMembers<K extends keyof TableRow<'workspace_members'>, S extends readonly K[]>(supabase: SupabaseClient<Database>, columns: S, filters: MemberFilters) {
    return selectAll<'workspace_members', K, S>(supabase, 'workspace_members', columns, { ...filters, organization_staff: false }, { column: 'created_at', ascending: true })
}

// The same members, each with the role they hold.
export function selectWorkspaceMembersWithRole<K extends keyof TableRow<'workspace_members'>, S extends readonly K[]>(supabase: SupabaseClient<Database>, columns: S, filters: MemberFilters) {
    return selectManyWithJoins(supabase, 'workspace_members', columns, ROLE_OF_MEMBERSHIP, { ...filters, organization_staff: false }, { column: 'created_at', ascending: true })
}

// The members whose role holds a permission, oldest first: who an alert about its subject reaches.
export async function membersWithPermission(supabase: SupabaseClient<Database>, workspaceId: number, key: PermissionKey): Promise<string[]> {
    const { data, error } = await selectWorkspaceMembersWithRole(supabase, ['user_id', 'role'] as const, { workspace_id: workspaceId })
    if (error) throw new Error(error.message)
    return (data ?? []).filter(member => permissionsOfMembership(member).has(key)).map(member => member.user_id)
}

// The members who hold the Admin role, oldest first.
export async function workspaceAdminIds(supabase: SupabaseClient<Database>, workspaceId: number): Promise<string[]> {
    const { data, error } = await selectWorkspaceMembersWithRole(supabase, ['user_id', 'role'] as const, { workspace_id: workspaceId })
    if (error) throw new Error(error.message)
    return (data ?? []).filter(isAdminMembership).map(member => member.user_id)
}

export function countWorkspaceMembers(supabase: SupabaseClient<Database>, filters: MemberFilters) {
    return selectCount(supabase, 'workspace_members', { ...filters, organization_staff: false })
}

// Those of `userIds` who are in the workspace for the organization that runs it.
export async function organizationStaffAmong(supabase: SupabaseClient<Database>, workspaceId: number, userIds: string[]): Promise<Set<string>> {
    if (userIds.length === 0) return new Set()
    const { data, error } = await selectAll(supabase, 'workspace_members', ['user_id'] as const, { workspace_id: workspaceId, user_id: userIds, organization_staff: true })
    if (error) throw new Error(error.message)
    return new Set(data.map(row => row.user_id))
}

// Who a trial's messages go to: the workspace's oldest member, the one who started it.
export async function earliestMember(supabase: SupabaseClient<Database>, workspaceId: number): Promise<string | null> {
    const { data } = await selectWorkspaceMembers(supabase, ['user_id'] as const, { workspace_id: workspaceId })
    return data?.[0]?.user_id ?? null
}

export async function earliestOrganizationStaff(supabase: SupabaseClient<Database>, workspaceId: number): Promise<string | null> {
    const { data } = await selectAll(supabase, 'workspace_members', ['user_id'] as const, { workspace_id: workspaceId, organization_staff: true }, { column: 'created_at', ascending: true })
    return data?.[0]?.user_id ?? null
}
