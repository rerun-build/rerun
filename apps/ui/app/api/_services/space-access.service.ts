import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'

import { toAccessLevel, type AccessLevel } from '@/app/api/_auth/access'
import { selectWorkspaceMembers, selectWorkspaceMembersWithRole } from '@/app/api/_auth/workspace-members'
import type { Database } from '@/app/api/database.types'
import type { AuditBy } from '@/app/api/_services/audit.service'
import { recordMemberBoxAccess } from '@/app/api/_services/members.service'
import { permissionsOfMembership } from '@/lib/auth/role-permissions'
import { failure, type ActionFailure } from '@/lib/i18n/action-error'
import { selectAll, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>
type SpaceMemberInsert = Database['public']['Tables']['space_members']['Insert']

type Change = { ok: true } | ActionFailure

// As the audit log keeps them, in English like everything the database keeps.
const ACCESS_LABELS: Record<AccessLevel, string> = { use: 'Can use', manage: 'Can manage' }

export async function spaceOfWorkspace(supabase: Client, workspaceId: number, spaceId: string) {
    const { data: space } = await selectMaybeSingle(supabase, 'spaces', ['id', 'workspace_id', 'name', 'visibility'] as const, { id: spaceId })
    return space && space.workspace_id === workspaceId ? space : null
}

// The people a Box names, with their level, among the members the client sees.
export async function listSpaceGrants(supabase: Client, workspaceId: number, spaceId: string): Promise<{ userId: string; access: AccessLevel }[] | null> {
    if (!(await spaceOfWorkspace(supabase, workspaceId, spaceId))) return null
    const [{ data: grantRows, error }, { data: memberRows }] = await Promise.all([
        selectAll(supabase, 'space_members', ['user_id', 'access'] as const, { space_id: spaceId, workspace_id: workspaceId }, { column: 'created_at', ascending: true }),
        selectWorkspaceMembers(supabase, ['user_id'] as const, { workspace_id: workspaceId }),
    ])
    if (error) throw new Error(error.message)
    const members = new Set((memberRows ?? []).map(member => member.user_id))
    return (grantRows ?? []).flatMap(row => {
        const access = toAccessLevel(row.access)
        return access && members.has(row.user_id) ? [{ userId: row.user_id, access }] : []
    })
}

// A level changed on an existing row keeps who granted it, so the creator of the Box stays known.
export async function grantSpaceAccess(supabase: Client, { workspaceId, spaceId, grantor, by }: { workspaceId: number; spaceId: string; grantor: string; by: AuditBy }, userIds: string[], access: AccessLevel): Promise<Change> {
    if (access !== 'use' && access !== 'manage') return failure('unknownAccessLevel')
    const targets = [...new Set(userIds)]
    if (targets.length === 0) return { ok: true }
    const space = await spaceOfWorkspace(supabase, workspaceId, spaceId)
    if (!space) return failure('boxNotFound')

    const [{ data: memberRows }, { data: existingRows }] = await Promise.all([
        selectWorkspaceMembersWithRole(supabase, ['user_id', 'role'] as const, { workspace_id: workspaceId, user_id: targets }),
        selectMany(supabase, 'space_members', ['user_id', 'granted_by', 'access'] as const, { space_id: spaceId, user_id: targets }),
    ])
    const reachesEveryBox = new Map((memberRows ?? []).map(m => [m.user_id, permissionsOfMembership(m).has('boxes.manageAll')]))
    if (targets.some(id => !reachesEveryBox.has(id))) return failure('userNotMember')
    if (targets.some(id => reachesEveryBox.get(id))) return failure('adminsAlwaysReachBoxes')

    const grantedBy = new Map((existingRows ?? []).map(row => [row.user_id, row.granted_by]))
    const rows: SpaceMemberInsert[] = targets.map(id => ({ space_id: spaceId, user_id: id, workspace_id: workspaceId, access, granted_by: grantedBy.has(id) ? grantedBy.get(id) : grantor }))
    const { error } = await supabase.from('space_members').upsert<SpaceMemberInsert>(rows, { onConflict: 'space_id,user_id' })
    if (error) return { ok: false, error: error.message }
    const had = new Map((existingRows ?? []).map(row => [row.user_id, toAccessLevel(row.access)]))
    for (const id of targets) {
        const before = had.get(id) ?? null
        if (before !== access) void recordMemberBoxAccess(workspaceId, by, id, { before: before ? ACCESS_LABELS[before] : null, after: ACCESS_LABELS[access], box: space.name })
    }
    return { ok: true }
}

export async function revokeSpaceAccess(supabase: Client, workspaceId: number, spaceId: string, userId: string, by: AuditBy): Promise<Change> {
    const space = await spaceOfWorkspace(supabase, workspaceId, spaceId)
    if (!space) return failure('boxNotFound')
    const { data: removed, error } = await supabase.from('space_members').delete().eq('space_id', spaceId).eq('user_id', userId).eq('workspace_id', workspaceId).select('access')
    if (error) return { ok: false, error: error.message }
    const before = toAccessLevel(removed?.[0]?.access)
    if (before) void recordMemberBoxAccess(workspaceId, by, userId, { before: ACCESS_LABELS[before], after: 'No access', box: space.name })
    return { ok: true }
}
