import type { SupabaseClient } from '@supabase/supabase-js'

import { BOX_NOT_FOUND, assertSpaceAccess, can, managesEveryBox, type Actor } from '@/app/api/_auth/access'
import { assertPermissionInSpace } from '@/app/api/_auth/permissions'
import { ensureWorkspaceNamed, resolveBoxName } from '@/app/api/_services/naming.service'
import { ensureWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import type { Database } from '@/app/api/database.types'
import { findRadialRect, rectOnSide, type SpaceSide } from '@/lib/board/space-layout'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectCount, selectMany } from '@/supabase/supabase-helpers'
import { AppError, failure, failureOf, type ActionFailure } from '@/lib/i18n/action-error'

// Creating, renaming and deleting a Box, with the workspace handed in rather than read from a
// session. The board's server actions are the browser's door onto these; the foreman, which
// runs its own loop on the hub, is the second caller, and both have to mean the same thing.
//
// A Box is a rectangle on the board that holds agents, not a machine: creating one is an insert.
// What it still does on the first call is make sure the workspace has a machine at all.

const SPACE_RECT_COLUMNS = ['id', 'name', 'col_start', 'row_start', 'col_end', 'row_end'] as const

// Oldest to newest: the rosette is drawn around the workspace's first Box, and `findRadialRect`
// reads that core at the head of the list.
const OLDEST_FIRST = { column: 'created_at', ascending: true } as const

export type ClaimedBox = { ok: true; spaceId: string; name: string; colStart: number; rowStart: number; colEnd: number; rowEnd: number } | ActionFailure

// The names already on the board, so the fallback ladder does not hand out a second "Marketing".
function takenNames(spaces: { name: string | null }[] | null): string[] {
    return (spaces ?? []).map(space => space.name ?? '').filter(Boolean)
}

// A member who creates a Box manages it: the row is what lets them configure what they put in it,
// and what keeps it in sight once they are scoped to named Boxes. A role that manages every Box needs none.
async function grantCreatorManage(actor: Actor, spaceIds: string[]): Promise<void> {
    if (actor.kind !== 'user' || managesEveryBox(actor) || !spaceIds.length) return
    const rows = spaceIds.map(spaceId => ({ space_id: spaceId, user_id: actor.userId, workspace_id: actor.workspaceId, access: 'manage', granted_by: actor.userId }))
    const { error } = await createServiceRoleClient().from('space_members').upsert<Database['public']['Tables']['space_members']['Insert']>(rows, { onConflict: 'space_id,user_id' })
    if (error) throw new Error(`Failed to give you access to the Box: ${error.message}`)
}

export async function createBox(params: { workspaceId: number; userId: string; actor: Actor; name?: string | null; from?: { spaceId: string; side: SpaceSide } }): Promise<ClaimedBox> {
    const { workspaceId, userId, actor } = params
    if (actor.workspaceId !== workspaceId) return failure('boxNotInWorkspace')
    if (!can(actor, 'boxes.create')) return failure('missingPermission')

    // Created from a face of an existing Box: the source's membership of the workspace is checked
    // before anything else.
    if (params.from) {
        try {
            await assertSpaceAccess(params.from.spaceId, 'use', actor)
        } catch (err) {
            return failureOf(err, BOX_NOT_FOUND)
        }
    }

    const engine = await ensureWorkspaceEngine(workspaceId).catch(err => failureOf(err, 'noActivePlan'))
    if (!engine.ok) return engine

    const supabase = createServiceRoleClient()

    const { data: spaces } = await selectMany(supabase, 'spaces', SPACE_RECT_COLUMNS, { workspace_id: workspaceId }, OLDEST_FIRST)
    const from = params.from
    const source = from ? spaces?.find(s => s.id === from.spaceId) : undefined
    const rect = source && from ? rectOnSide(source, from.side, spaces ?? []) : findRadialRect(spaces ?? [])
    const name = await resolveBoxName({ workspaceId, taken: takenNames(spaces), proposed: params.name })

    const { data, error } = await supabase
        .from('spaces')
        .insert<Database['public']['Tables']['spaces']['Insert']>({
            workspace_id: workspaceId,
            col_start: rect.colStart,
            row_start: rect.rowStart,
            col_end: rect.colEnd,
            row_end: rect.rowEnd,
            name,
        })
        .select('id')
        .single()

    if (error) return { ok: false, error: error.message }
    const spaceId = (data as { id: string }).id
    try {
        await grantCreatorManage(actor, [spaceId])
    } catch (err) {
        await supabase.from('spaces').delete().eq('id', spaceId)
        return failureOf(err, 'boxCreateFailed')
    }

    // For most callers this is the workspace's first Box, and the last chance to name the workspace
    // if the survey's own attempt failed.
    await ensureWorkspaceNamed({ workspaceId, userId })
    // The corner comes back so the caller can rebase the anchors picked during onboarding: they
    // were relative to the board's placeholder, which does not sit where this Space does. The far
    // corner and the resolved name are for the foreman, which places agents inside those bounds
    // in the same turn, before any board map has been redrawn.
    return { ok: true, spaceId, name, colStart: rect.colStart, rowStart: rect.rowStart, colEnd: rect.colEnd, rowEnd: rect.rowEnd }
}

// A whole organization at once: the Foreman draws the company's divisions and places them in a
// single gesture, rather than in six round trips in front of the user. Sequential, not parallel,
// because each createBox rereads the board to choose its place: launched together, two Boxes would
// aim at the same slot. It is also what draws the rosette: the first of the array is the company's
// core, the next ones line up against its faces, in the order received. A failure midway does not
// undo the previous ones, it is returned as is in the list, and the caller is to say so.
export async function createBoxes(params: { workspaceId: number; userId: string; actor: Actor; names: string[] }): Promise<ClaimedBox[]> {
    const results: ClaimedBox[] = []
    for (const name of params.names) {
        results.push(await createBox({ workspaceId: params.workspaceId, userId: params.userId, actor: params.actor, name }))
    }
    return results
}

export async function renameBox(actor: Actor, spaceId: string, newName: string): Promise<void> {
    await assertPermissionInSpace(spaceId, 'boxes.delete', actor)
    const supabase = createServiceRoleClient()
    const { error } = await supabase.from('spaces').update<Database['public']['Tables']['spaces']['Update']>({ name: newName }).eq('id', spaceId)
    if (error) throw new AppError('renameBoxFailedBecause', { message: error.message })
}

const DETACH_BATCH = 2000

// Deleting a Box no longer takes a machine down with it, so the agents drawn in it would be
// dropped from Supabase by the cascade while the engine kept running them forever: their
// schedules would keep firing and keep spending. An empty Box is the only one that can go.
async function assertBoxHoldsNoCoworkers(supabase: SupabaseClient<Database>, spaceId: string): Promise<void> {
    const { data: agents } = await selectCount(supabase, 'agents', { space_id: spaceId })
    if (agents) throw new AppError('boxStillHoldsCoworkers', { count: agents })
}

// The foreign key would null every notification of the Box in the delete itself, past the
// statement timeout once its coworkers have run on a schedule for a while (RER-214).
async function detachBoxNotifications(supabase: SupabaseClient<Database>, spaceId: string): Promise<void> {
    for (;;) {
        const { data: boundary, error: readError } = await selectMany(supabase, 'notifications', ['created_at'] as const, { space_id: spaceId }, { column: 'created_at', ascending: true }, 1, DETACH_BATCH - 1)
        if (readError) throw new AppError('deleteBoxFailedBecause', { message: readError.message })

        const detach = supabase.from('notifications').update<Database['public']['Tables']['notifications']['Update']>({ space_id: null }).eq('space_id', spaceId)
        const last = boundary?.[0]?.created_at
        const { error } = await (last ? detach.lte('created_at', last) : detach)
        if (error) throw new AppError('deleteBoxFailedBecause', { message: error.message })
        if (!last) return
    }
}

export async function deleteBox(actor: Actor, spaceId: string): Promise<void> {
    await assertPermissionInSpace(spaceId, 'boxes.delete', actor)

    const supabase = createServiceRoleClient()
    await assertBoxHoldsNoCoworkers(supabase, spaceId)
    await detachBoxNotifications(supabase, spaceId)
    // A coworker moved into the Box while its notifications were being detached would go with it.
    await assertBoxHoldsNoCoworkers(supabase, spaceId)

    const { error } = await supabase.from('spaces').delete().eq('id', spaceId)
    if (error) throw new AppError('deleteBoxFailedBecause', { message: error.message })
}
