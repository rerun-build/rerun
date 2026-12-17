import type { SupabaseClient } from '@supabase/supabase-js'

import { boxAccessOf, toAccessLevel } from '@/app/api/_auth/access'
import { toBoxScope } from '@/app/api/_auth/box-scope'
import type { Database } from '@/app/api/database.types'
import { permissionsOfMembership } from '@/lib/auth/role-permissions'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

// `role_id` names the role whose permissions decide; a row read without it (a fixture) holds what its
// legacy role did.
type Membership = { user_id: string; role: Database['public']['Enums']['workspace_role']; role_id?: string | null; box_scope: string }

// The members who reach a Box, with the same rule as everywhere else: who a notification from it goes
// to, and who a conversation of its coworkers can mention. The Box, its grants and the roles of the
// members are read once for the whole list. A Box that is gone keeps the roles that reach every Box.
export async function membersReachingBox<M extends Membership>(supabase: SupabaseClient<Database>, workspaceId: number, spaceId: string | null, memberships: M[]): Promise<M[]> {
    if (!spaceId) return memberships
    const roleIds = [...new Set(memberships.flatMap(m => (m.role_id ? [m.role_id] : [])))]
    const [{ data: space }, { data: grants }, { data: roles }] = await Promise.all([
        selectMaybeSingle(supabase, 'spaces', ['workspace_id', 'visibility'] as const, { id: spaceId }),
        selectMany(supabase, 'space_members', ['user_id', 'access'] as const, { space_id: spaceId }),
        roleIds.length ? selectMany(supabase, 'workspace_roles', ['id', 'kind', 'permissions'] as const, { id: roleIds, workspace_id: workspaceId }) : Promise.resolve({ data: [] }),
    ])
    const box = space ?? { workspace_id: workspaceId, visibility: 'restricted' }
    const grantOf = new Map((grants ?? []).map(grant => [grant.user_id, toAccessLevel(grant.access)]))
    const roleById = new Map((roles ?? []).map(role => [role.id, role]))
    return memberships.filter(m => {
        const permissions = permissionsOfMembership({ role: m.role, roleRow: m.role_id ? roleById.get(m.role_id) : null })
        return boxAccessOf({ kind: 'user', userId: m.user_id, workspaceId, role: m.role, boxScope: toBoxScope(m.box_scope), permissions }, box, grantOf.get(m.user_id) ?? null) !== 'none'
    })
}
