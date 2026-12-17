'use server'

import type { PermissionKey } from '@rerun/contracts'

import { boxAccessOf, toAccessLevel, toVisibility, type AccessLevel, type BoxAccess, type SpaceVisibility } from '@/app/api/_auth/access'
import { requireWorkspaceContext, toBoxScope, type BoxScope } from '@/app/api/_auth/ownership'
import { contextCan, requirePermission } from '@/app/api/_auth/permissions'
import type { Database } from '@/app/api/database.types'
import { recordAudit } from '@/app/api/_services/audit.service'
import { resolveMemberIdentities } from '@/app/api/_services/members.service'
import { selectWorkspaceMembersWithRole } from '@/app/api/_auth/workspace-members'
import { selectAll, selectMaybeSingleWithJoins } from '@/supabase/supabase-helpers'
import { ROLE_OF_MEMBERSHIP, permissionsOfMembership } from '@/lib/auth/role-permissions'
import { grantSpaceAccess, revokeSpaceAccess, spaceOfWorkspace } from '@/app/api/_services/space-access.service'

import { failure, failureOf, type ErrorCode } from '@/lib/i18n/action-error'
import type { ActionResult } from './space.actions'
import { sitsInABox } from '@/lib/agents/in-box'

const BOX_ACCESS_ADMIN_ONLY = 'adminOnlyBoxAccess' satisfies ErrorCode

// As the audit log keeps them, in English like everything the database keeps.
const VISIBILITY_LABELS: Record<SpaceVisibility, string> = { workspace: 'Whole workspace', restricted: 'Invited people only' }

export type SpaceAccessPerson = { userId: string; access: AccessLevel; grantedBy: string | null; createdBox: boolean }
// `reachesEveryBox`: their role manages every Box, so no row of a Box names them.
export type SpaceAccessMember = { userId: string; email: string | null; reachesEveryBox: boolean }
export type SpaceAccessCoworker = { id: string; name: string }
export type SpaceAccessView = { spaceId: string; name: string | null; visibility: SpaceVisibility; coworkers: SpaceAccessCoworker[]; people: SpaceAccessPerson[]; members: SpaceAccessMember[] }

// Where a person's level on a Box comes from: a role that manages every Box (`admin`), a row naming
// them, the Box being open to a person whose scope is `all`, or nothing.
type MemberBoxSource = 'admin' | 'assigned' | 'workspace' | 'none'
export type MemberBoxAccess = { spaceId: string; name: string | null; agentCount: number; visibility: SpaceVisibility; access: BoxAccess; source: MemberBoxSource }
export type MemberAccessView = { userId: string; reachesEveryBox: boolean; boxScope: BoxScope; boxes: MemberBoxAccess[] }

export async function getSpaceAccessAction(spaceId: string): Promise<ActionResult<SpaceAccessView>> {
    try {
        const { workspace, supabase } = await requirePermission('boxes.access', BOX_ACCESS_ADMIN_ONLY)
        const space = await spaceOfWorkspace(supabase, workspace.id, spaceId)
        if (!space) return failure('boxNotFound')

        const [{ data: agentRows }, { data: grantRows }, { data: memberRows }] = await Promise.all([
            selectAll(supabase, 'agents', ['id', 'name'] as const, { workspace_id: workspace.id, space_id: spaceId }, { column: 'created_at', ascending: true }),
            selectAll(supabase, 'space_members', ['user_id', 'access', 'granted_by'] as const, { space_id: spaceId, workspace_id: workspace.id }, { column: 'created_at', ascending: true }),
            selectWorkspaceMembersWithRole(supabase, ['user_id', 'role'] as const, { workspace_id: workspace.id }),
        ])
        const members = memberRows ?? []
        const identities = await resolveMemberIdentities(supabase, members.map(m => m.user_id))

        const memberIds = new Set(members.map(m => m.user_id))
        const people: SpaceAccessPerson[] = (grantRows ?? []).flatMap(row => {
            const access = toAccessLevel(row.access)
            return access && memberIds.has(row.user_id) ? [{ userId: row.user_id, access, grantedBy: row.granted_by, createdBox: row.granted_by === row.user_id }] : []
        })

        return {
            ok: true,
            spaceId: space.id,
            name: space.name,
            visibility: toVisibility(space.visibility),
            coworkers: (agentRows ?? []).map(agent => ({ id: agent.id, name: agent.name })),
            people,
            members: members.map(m => ({ userId: m.user_id, email: identities.get(m.user_id)?.email ?? null, reachesEveryBox: permissionsOfMembership(m).has('boxes.manageAll') })),
        }
    } catch (err) {
        return failureOf(err, 'loadBoxAccessFailed')
    }
}

export async function setSpaceVisibilityAction(spaceId: string, visibility: SpaceVisibility): Promise<ActionResult> {
    try {
        const { userId, workspace, supabase } = await requirePermission('boxes.access', BOX_ACCESS_ADMIN_ONLY)
        if (visibility !== 'workspace' && visibility !== 'restricted') return failure('unknownVisibility')
        const space = await spaceOfWorkspace(supabase, workspace.id, spaceId)
        if (!space) return failure('boxNotFound')

        const { error } = await supabase.from('spaces').update<Database['public']['Tables']['spaces']['Update']>({ visibility }).eq('id', spaceId).eq('workspace_id', workspace.id)
        if (error) return { ok: false, error: error.message }
        const before = toVisibility(space.visibility)
        if (before !== visibility) void recordAudit(workspace.id, { kind: 'member', userId }, { action: 'boxVisibilityChanged', target: space.name ?? '', box: space.name, before: VISIBILITY_LABELS[before], after: VISIBILITY_LABELS[visibility] })
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'changeBoxAccessFailed')
    }
}

export async function grantSpaceAccessAction(spaceId: string, userIds: string[], access: AccessLevel): Promise<ActionResult> {
    try {
        const { userId: grantor, workspace, supabase } = await requirePermission('boxes.access', BOX_ACCESS_ADMIN_ONLY)
        return await grantSpaceAccess(supabase, { workspaceId: workspace.id, spaceId, grantor, by: { kind: 'member', userId: grantor } }, userIds, access)
    } catch (err) {
        return failureOf(err, 'grantBoxAccessFailed')
    }
}

export async function revokeSpaceAccessAction(spaceId: string, userId: string): Promise<ActionResult> {
    try {
        const { userId: revoker, workspace, supabase } = await requirePermission('boxes.access', BOX_ACCESS_ADMIN_ONLY)
        return await revokeSpaceAccess(supabase, workspace.id, spaceId, userId, { kind: 'member', userId: revoker })
    } catch (err) {
        return failureOf(err, 'revokeBoxAccessFailed')
    }
}

function sourceOf(permissions: ReadonlySet<PermissionKey>, grant: AccessLevel | null, access: BoxAccess): MemberBoxSource {
    if (permissions.has('boxes.manageAll')) return 'admin'
    if (grant) return 'assigned'
    return access === 'use' ? 'workspace' : 'none'
}

// Every Box of the workspace seen from one person. A member reads only themselves, and only the
// Boxes they reach: the others do not exist for them.
export async function listMemberAccessAction(targetUserId: string): Promise<ActionResult<MemberAccessView>> {
    try {
        const ctx = await requireWorkspaceContext()
        const seesEveryone = contextCan(ctx, 'boxes.access')
        if (!seesEveryone && targetUserId !== ctx.userId) return failure('adminOnlyMemberBoxes')
        const { workspace, supabase } = ctx

        const { data: target } = await selectMaybeSingleWithJoins(supabase, 'workspace_members', ['role', 'box_scope'] as const, ROLE_OF_MEMBERSHIP, { user_id: targetUserId, workspace_id: workspace.id, ...(targetUserId === ctx.userId ? {} : { organization_staff: false }) })
        if (!target) return failure('userNotMember')

        const [{ data: spaceRows }, { data: agentRows }, { data: grantRows }] = await Promise.all([
            selectAll(supabase, 'spaces', ['id', 'workspace_id', 'name', 'visibility'] as const, { workspace_id: workspace.id }, { column: 'created_at', ascending: true }),
            selectAll(supabase, 'agents', ['space_id'] as const, { workspace_id: workspace.id, kind: 'coworker' }),
            selectAll(supabase, 'space_members', ['space_id', 'access'] as const, { user_id: targetUserId, workspace_id: workspace.id }),
        ])

        const agentCount = new Map<string, number>()
        for (const agent of (agentRows ?? []).filter(sitsInABox)) agentCount.set(agent.space_id, (agentCount.get(agent.space_id) ?? 0) + 1)
        const grantOf = new Map((grantRows ?? []).map(row => [row.space_id, toAccessLevel(row.access)]))
        const boxScope = toBoxScope(target.box_scope)
        const permissions = permissionsOfMembership(target)
        const actor = { kind: 'user' as const, userId: targetUserId, workspaceId: workspace.id, role: target.role, boxScope, permissions }

        const boxes = (spaceRows ?? [])
            .map((space): MemberBoxAccess => {
                const grant = grantOf.get(space.id) ?? null
                const access = boxAccessOf(actor, space, grant)
                return { spaceId: space.id, name: space.name, agentCount: agentCount.get(space.id) ?? 0, visibility: toVisibility(space.visibility), access, source: sourceOf(permissions, grant, access) }
            })
            .filter(box => seesEveryone || box.access !== 'none')

        return { ok: true, userId: targetUserId, reachesEveryBox: permissions.has('boxes.manageAll'), boxScope, boxes }
    } catch (err) {
        return failureOf(err, 'loadMemberBoxesFailed')
    }
}
