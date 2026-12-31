import { isStoragePackOffered } from '@rerun/cloud/billing'
import { agentAddress, OTHER_COWORKERS_PLACE_ID, type MachineStorage, type MachineStorageView, type StoragePlace, type StorageRef } from '@rerun/contracts'

import { actorFromContext, reachesEveryBox, visibleAgentIds } from '@/app/api/_auth/access'
import { contextPermissions, type WorkspaceContext } from '@/app/api/_auth/ownership'
import { getWorkspaceConnection, NoEngineError } from '@/app/api/_services/workspace-engine.service'
import { agentFilesBase, clearMachineStorage, deleteFile, getMachineStorage, SHARED_FILES_BASE } from '@/lib/engine/client'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll } from '@/supabase/supabase-helpers'

const STORAGE_AGENT_COLUMNS = ['name', 'kind', 'engine_agent_id'] as const

function addStorageFor(ctx: WorkspaceContext): MachineStorageView['addStorage'] {
    if (!isStoragePackOffered(ctx.workspace)) return null
    return contextPermissions(ctx).has('workspace.billing') ? 'yes' : 'adminOnly'
}

// The coworkers by their name in the app. A member kept out of some Box sees what the coworkers there
// take in one line, never their names nor their files, and of the home its size alone: a folder there says
// neither whose it is nor for which client.
async function asSeenBy(ctx: WorkspaceContext, storage: MachineStorage): Promise<MachineStorage> {
    const actor = actorFromContext(ctx)
    const [visible, everyBox, { data: agents }] = await Promise.all([visibleAgentIds(actor), reachesEveryBox(actor), selectAll(createServiceRoleClient(), 'agents', ['id', ...STORAGE_AGENT_COLUMNS], { workspace_id: ctx.workspace.id })])
    const byEngineId = new Map((agents ?? []).flatMap(agent => (agent.engine_agent_id ? [[agent.engine_agent_id, agent] as const] : [])))
    const reached = (engineId: string) => {
        const agent = byEngineId.get(engineId)
        return visible === 'all' || (!!agent && visible.has(agent.id))
    }
    const hidden = storage.places.filter(place => place.coworker && !reached(place.coworker.id))
    const others: StoragePlace[] = hidden.length
        ? [{ id: OTHER_COWORKERS_PLACE_ID, kind: 'coworker', bytes: hidden.reduce((sum, place) => sum + place.bytes, 0), grewBytes: hidden.reduce((sum, place) => sum + place.grewBytes, 0), largest: [], clearable: false }]
        : []
    const places = storage.places.flatMap((place): StoragePlace[] => {
        if (hidden.includes(place)) return []
        const largest = place.kind === 'home' && !everyBox ? [] : place.largest.filter(item => item.ref?.root !== 'agent' || reached(item.ref.agentId))
        if (!place.coworker) return [{ ...place, largest }]
        // Its id in the app draws its face; the refs of its files keep the engine's, which frees them.
        const agent = byEngineId.get(place.coworker.id)
        return [{ ...place, largest, coworker: agent ? { id: agentAddress(agent), name: agent.name } : place.coworker }]
    })
    return { ...storage, places: [...places, ...others] }
}

// The Storage page: what fills the disk of the workspace's machine, measured by its engine.
export async function readMachineStorageView(ctx: WorkspaceContext, { fresh = false }: { fresh?: boolean } = {}): Promise<MachineStorageView> {
    const base = { canFree: contextPermissions(ctx).has('workspace.machine'), addStorage: addStorageFor(ctx) }
    try {
        const answer = await getMachineStorage(await getWorkspaceConnection(ctx.workspace.id), { fresh })
        if (!answer) return { ...base, state: 'outdated', storage: null, measuring: false }
        return { ...base, state: 'ready', storage: answer.storage && (await asSeenBy(ctx, answer.storage)), measuring: answer.measuring }
    } catch (err) {
        if (!(err instanceof NoEngineError)) console.error('[machine-storage]', err)
        return { ...base, state: err instanceof NoEngineError ? 'noEngine' : 'unreachable', storage: null, measuring: false }
    }
}

// Frees what a role that manages the machine picked, one after the other, then asks the engine to measure again. A file goes
// through the files routes of the engine, which keep it inside the coworker's workspace or the shared
// folder; a cache is only ever one the engine lists.
export async function freeMachineStorage(ctx: WorkspaceContext, refs: readonly StorageRef[]): Promise<MachineStorageView> {
    const conn = await getWorkspaceConnection(ctx.workspace.id)
    for (const ref of refs) {
        if (ref.root === 'agent') await deleteFile(conn, agentFilesBase(ref.agentId), ref.path)
        else if (ref.root === 'shared') await deleteFile(conn, SHARED_FILES_BASE, ref.path)
        else if (ref.root === 'caches') await clearMachineStorage(conn, { target: 'caches', cache: ref.cache })
        else await clearMachineStorage(conn, { target: 'logs' })
    }
    return readMachineStorageView(ctx, { fresh: true })
}
