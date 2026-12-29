import 'server-only'

import { FOREMAN_AGENT_ID, personReadsBrainPage, type BrainAccessDirectory, type BrainPageAccess, type BrainPageSummary } from '@rerun/contracts'
import { boxAccessOf, toAccessLevel, type UserActor } from '@/app/api/_auth/access'
import { toBoxScope } from '@/app/api/_auth/box-scope'
import { brainReaderOf } from '@/app/api/_auth/brain-reader'
import { selectWorkspaceMembersWithRole } from '@/app/api/_auth/workspace-members'
import { engineToHub, hubToEngine, readAudienceDirectory, type AudienceDirectory } from '@/app/api/_services/brain-skill-audience.service'
import { resolveMemberIdentities } from '@/app/api/_services/members.service'
import { permissionsOfMembership } from '@/lib/auth/role-permissions'
import { keepHidden, mapCoworkerIds } from '@/lib/brain/skill-audience'
import * as engine from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'
import { AppError } from '@/lib/i18n/action-error'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll } from '@/supabase/supabase-helpers'

export type VisibleToPerson = { boxes: ReadonlySet<string>; coworkers: ReadonlySet<string> } | 'all'

// Every member of the workspace, with the Boxes they reach among those the person choosing sees: the
// picker ticks a member a chosen Box already lets in, and an admin, who reads every page.
export async function readAccessDirectory(workspaceId: number, visibleBoxes: 'all' | ReadonlySet<string>): Promise<BrainAccessDirectory> {
    const supabase = createServiceRoleClient()
    const [members, spaces, grants] = await Promise.all([
        selectWorkspaceMembersWithRole(supabase, ['user_id', 'role', 'box_scope'] as const, { workspace_id: workspaceId }),
        selectAll(supabase, 'spaces', ['id', 'workspace_id', 'visibility'] as const, { workspace_id: workspaceId }),
        selectAll(supabase, 'space_members', ['user_id', 'space_id', 'access'] as const, { workspace_id: workspaceId }),
    ])
    if (members.error) throw members.error
    if (spaces.error) throw spaces.error
    if (grants.error) throw grants.error
    const rows = members.data ?? []
    const identities = await resolveMemberIdentities(supabase, rows.map(row => row.user_id))
    const shown = (spaces.data ?? []).filter(space => visibleBoxes === 'all' || visibleBoxes.has(space.id))
    const grantOf = new Map((grants.data ?? []).map(grant => [`${grant.user_id}:${grant.space_id}`, toAccessLevel(grant.access)]))
    return {
        members: rows.map(row => {
            const permissions = permissionsOfMembership(row)
            const actor = { kind: 'user' as const, userId: row.user_id, workspaceId, role: row.role, boxScope: toBoxScope(row.box_scope), organizationStaff: false, permissions }
            const seesEvery = permissions.has('boxes.manageAll') || permissions.has('boxes.seeAll')
            const identity = identities.get(row.user_id)
            return {
                id: row.user_id,
                name: identity?.name ?? identity?.email ?? '',
                photo: identity?.avatarUrl ?? null,
                reaches: seesEvery ? 'all' : shown.filter(space => boxAccessOf(actor, space, grantOf.get(`${row.user_id}:${space.id}`) ?? null) !== 'none').map(space => space.id),
                readsAll: permissions.has('boxes.manageAll'),
            }
        }),
    }
}

// The Chief of Staff reads a page as the person it speaks for, and alone only what the whole workspace
// reads: it is never named on one.
function mapAccessCoworkers(access: BrainPageAccess, ids: ReadonlyMap<string, string>): BrainPageAccess {
    return access && { ...access, coworkers: mapCoworkerIds(access.coworkers.filter(id => id !== FOREMAN_AGENT_ID), ids) }
}

const namesCoworkers = (access: BrainPageAccess) => !!access?.coworkers.length

// The pages as the screen reads them: who reads each, in the hub's ids. The directory is read only
// when a page names a coworker.
export async function hubPagesOf<T extends Pick<BrainPageSummary, 'access'>>(workspaceId: number, pages: T[]): Promise<T[]> {
    if (!pages.some(page => namesCoworkers(page.access))) return pages
    const ids = engineToHub(await readAudienceDirectory(workspaceId))
    return pages.map(page => ({ ...page, access: mapAccessCoworkers(page.access, ids) }))
}

export async function hubDetailOf(workspaceId: number, detail: engine.BrainPageDetail): Promise<engine.BrainPageDetail> {
    const [page] = await hubPagesOf(workspaceId, [detail.page])
    return { ...detail, page }
}

async function requirePageAccess(conn: EngineConnection): Promise<void> {
    if (!(await engine.supportsBrainPageAccess(conn))) throw new AppError('brainPageAccessOutdated')
}

// Saves who reads a page, in the hub's ids. The Boxes and coworkers the person cannot see keep their
// place, and someone who would lose the page by saving it stays among its readers.
export async function saveBrainPageAccess(params: { conn: EngineConnection; actor: UserActor; slug: string; access: BrainPageAccess; visible: VisibleToPerson }): Promise<engine.BrainPageDetail> {
    const { conn, actor, slug } = params
    await requirePageAccess(conn)
    const supabase = createServiceRoleClient()
    const [directory, current, members, reader] = await Promise.all([
        readAudienceDirectory(actor.workspaceId),
        engine.readBrainPage(conn, slug),
        selectWorkspaceMembersWithRole(supabase, ['user_id'] as const, { workspace_id: actor.workspaceId }),
        brainReaderOf(actor),
    ])
    if (members.error) throw members.error
    const next = nextAccess(mapAccessCoworkers(current.page.access, engineToHub(directory)), params.access, params.visible, directory, new Set((members.data ?? []).map(row => row.user_id)))
    const kept = next && !personReadsBrainPage(next, reader) ? { ...next, members: [...next.members, actor.userId] } : next
    return hubDetailOf(actor.workspaceId, await engine.setBrainPageAccess(conn, slug, mapAccessCoworkers(kept, hubToEngine(directory))))
}

function nextAccess(current: BrainPageAccess, asked: BrainPageAccess, visible: VisibleToPerson, directory: AudienceDirectory, memberIds: ReadonlySet<string>): BrainPageAccess {
    if (!asked) return null
    const knownBoxes = new Set(directory.boxes.map(box => box.id))
    const filed = { boxes: asked.boxes.filter(id => knownBoxes.has(id)), coworkers: asked.coworkers }
    const placed = visible === 'all' || !current ? filed : (keepHidden(current, filed, visible) ?? filed)
    return { members: [...new Set(asked.members.filter(id => memberIds.has(id)))], boxes: placed.boxes, coworkers: placed.coworkers }
}
