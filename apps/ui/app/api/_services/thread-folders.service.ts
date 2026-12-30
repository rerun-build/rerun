import 'server-only'

import { actorFromContext, assertAgentAccess, type Actor } from '@/app/api/_auth/access'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { listAgentSessions, NOT_ARCHIVED, ownerFilterOf } from '@/app/api/_services/session-history.service'
import { ApiError } from '@/lib/api-error'
import { createThreadFolder as createEngineFolder, deleteThreadFolder as deleteEngineFolder, EngineRequestError, fileConversation as fileOnEngine, listThreadFolders as listEngineFolders, renameThreadFolder as renameEngineFolder, supportsThreadFolders } from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'
import { refusal } from '@/lib/i18n/action-error'
import { reportBestEffortFailure, type ThreadFolder, type ThreadFolderFilter, type ThreadFolders, type ThreadOrigin, type RoutineRef, type SessionHistoryPage, type ThreadPlaces, type GeneralThreadPage } from '@rerun/contracts'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { listGeneralThreads } from '@/app/api/_services/general-threads.service'
import { listAgentThreadPlaces } from '@/app/api/_services/thread-places.service'
import { unseenConversationIds } from '@/app/api/_services/unseen-conversations.service'
import type { HistoryOptions, SessionHistoryFilter } from '@/lib/chat/history-filter'
import { idChunks, type FiledThread, type FolderOf } from '@/lib/chat/filed-threads'
import { fallbackAfter } from '@/lib/fallback-after'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

// Where a coworker's folders live for one caller: its engine, and whose folders they are.
type FolderScope = { agentId: string; conn: EngineConnection; engineAgentId: string; owner: string | null; ownerFilter: { owner_user_id?: string } }

const FILED_COLUMNS = ['id', 'engine_session_id', 'source', 'title', 'automation_name'] as const

// The places of the list wait on where threads are filed: a machine that hangs leaves them as they were
// before folders rather than holding the list up. Past it, the list shows no folder section either.
export const FOLDERS_READ_MS = 3_000

// Null when the caller sees none of the coworker's conversations, or when its engine predates folders.
async function folderScope(agentId: string, actor?: Actor): Promise<FolderScope | null> {
    const { actor: caller, agent } = await assertAgentAccess(agentId, 'use', actor)
    const owner = ownerFilterOf(agent, caller)
    if (!owner) return null
    const target = await resolveAgentTarget(agentId, 'use', caller)
    if (!(await supportsThreadFolders(target.conn))) return null
    return { agentId: agent.id, conn: target.conn, engineAgentId: target.engineAgentId, owner: owner.filter.owner_user_id ?? null, ownerFilter: owner.filter }
}

async function writableScope(agentId: string, actor?: Actor): Promise<FolderScope> {
    const scope = await folderScope(agentId, actor)
    if (!scope) throw new ApiError(409, refusal('threadFoldersEngineOutdated'))
    return scope
}

function refusedByEngine(err: unknown): never {
    if (err instanceof EngineRequestError && err.status === 404) throw new ApiError(404, refusal('threadFolderNotFound'))
    if (err instanceof EngineRequestError && err.status === 400) throw new ApiError(400, refusal('threadFolderTooDeep'))
    throw err
}

// The threads of `ids` the list still shows: archived ones and Generals left out.
async function liveThreads(scope: FolderScope, ids: string[]) {
    const supabase = createServiceRoleClient()
    const reads = await Promise.all(idChunks(ids).map(chunk => selectMany(supabase, 'sessions', FILED_COLUMNS, { agent_id: scope.agentId, ...scope.ownerFilter, kind: 'thread', ...NOT_ARCHIVED, engine_session_id: chunk })))
    return reads.flatMap(read => {
        if (read.error) throw read.error
        return read.data ?? []
    })
}

async function readFolders(scope: FolderScope) {
    const folders = await listEngineFolders(scope.conn, scope.engineAgentId, scope.owner)
    const folderOf = new Map(folders.flatMap(folder => folder.sessionIds.map(sessionId => [sessionId, folder.id] as const)))
    return { folders, folderOf }
}

/** The caller's folders of a coworker, each with the threads filed in it; unavailable while its engine cannot keep them. */
export async function listThreadFolders(agentId: string, actor?: Actor): Promise<ThreadFolders> {
    const scope = await folderScope(agentId, actor)
    if (!scope) return { folders: [], available: false }
    const { folders, folderOf } = await readFolders(scope)
    const live = folderOf.size > 0 ? await liveThreads(scope, [...folderOf.keys()]) : []
    const filed = new Map<string, string[]>()
    for (const row of live) {
        const folderId = folderOf.get(row.engine_session_id)
        if (folderId) filed.set(folderId, [...(filed.get(folderId) ?? []), row.id])
    }
    return {
        folders: folders.map(folder => {
            const conversationIds = filed.get(folder.id) ?? []
            return { id: folder.id, name: folder.name, parentId: folder.parentId, count: conversationIds.length, conversationIds }
        }),
        available: true,
    }
}

/**
 * Which folder each filed thread of the coworker sits in, for the places of the list to leave them out.
 * Empty when nothing can be read: the threads then show in their places as they did before folders.
 */
export async function filedThreads(agentId: string, actor?: Actor): Promise<FolderOf> {
    const read = async (): Promise<FolderOf> => {
        try {
            const scope = await folderScope(agentId, actor)
            return scope ? (await readFolders(scope)).folderOf : new Map()
        } catch (err) {
            reportBestEffortFailure(err, 'thread folders')
            return new Map()
        }
    }
    return fallbackAfter(read(), new Map(), FOLDERS_READ_MS)
}

/** The filed threads the list still shows, with what places them, for the places to leave them out of their counts. */
async function filedLiveThreads(agentId: string, actor?: Actor): Promise<FiledThread[]> {
    const read = async (): Promise<FiledThread[]> => {
        try {
            const scope = await folderScope(agentId, actor)
            if (!scope) return []
            const { folderOf } = await readFolders(scope)
            if (folderOf.size === 0) return []
            const live = await liveThreads(scope, [...folderOf.keys()])
            return live.map(row => ({ engineSessionId: row.engine_session_id, folderId: folderOf.get(row.engine_session_id) ?? '', source: row.source, title: row.title, automationName: row.automation_name }))
        } catch (err) {
            reportBestEffortFailure(err, 'thread folders')
            return []
        }
    }
    return fallbackAfter(read(), [], FOLDERS_READ_MS)
}

export async function createThreadFolder(agentId: string, folder: { name: string; parentId: string | null }, actor?: Actor): Promise<ThreadFolder> {
    const scope = await writableScope(agentId, actor)
    const created = await createEngineFolder(scope.conn, scope.engineAgentId, scope.owner, folder).catch(refusedByEngine)
    return { id: created.id, name: created.name, parentId: created.parentId, count: 0, conversationIds: [] }
}

export async function renameThreadFolder(agentId: string, folderId: string, name: string, actor?: Actor): Promise<void> {
    const scope = await writableScope(agentId, actor)
    await renameEngineFolder(scope.conn, scope.engineAgentId, scope.owner, folderId, name).catch(refusedByEngine)
}

// Its sub-folders go with it, and the threads they held go back to their places.
export async function deleteThreadFolder(agentId: string, folderId: string, actor?: Actor): Promise<void> {
    const scope = await writableScope(agentId, actor)
    await deleteEngineFolder(scope.conn, scope.engineAgentId, scope.owner, folderId).catch(refusedByEngine)
}

/** Files one of the caller's conversations of a coworker in a folder, or takes it out with null. */
export async function fileThread(agentId: string, sessionId: string, folderId: string | null, actor?: Actor): Promise<void> {
    const scope = await writableScope(agentId, actor)
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'sessions', ['engine_session_id'] as const, { id: sessionId, agent_id: scope.agentId, ...scope.ownerFilter, kind: 'thread' })
    if (error) throw error
    if (!data) throw new ApiError(404, refusal('conversationNotFound'))
    await fileOnEngine(scope.conn, scope.engineAgentId, scope.owner, data.engine_session_id, folderId).catch(refusedByEngine)
}

/** A page of the coworker's history; asked for the threads of one folder or of none, it reads where each one is filed first. */
export async function listSessionsOfPlace(agentId: string, actor: Actor | undefined, filter: SessionHistoryFilter, before: string | undefined, options: HistoryOptions, limit: number): Promise<SessionHistoryPage> {
    const filed = options?.folder ? await filedThreads(agentId, actor) : undefined
    return listAgentSessions(agentId, actor, filter, before, options, limit, filed)
}

/** How many threads each place holds, the filed ones left out when `filedOut`. */
export async function listThreadPlaces(agentId: string, actor: Actor | undefined, filedOut: boolean): Promise<ThreadPlaces> {
    return listAgentThreadPlaces(agentId, actor, filedOut ? await filedLiveThreads(agentId, actor) : [])
}

/** The threads of General as the app reads them, of one folder or of none when it asks, each with whether the caller has yet to open it. */
export async function listGeneralThreadsOfPlace(ctx: WorkspaceContext, agentId: string, before: string | undefined, origin: ThreadOrigin | undefined, routine: RoutineRef | undefined, folder: ThreadFolderFilter | undefined): Promise<GeneralThreadPage> {
    const filed = folder ? { folder, folderOf: await filedThreads(agentId, actorFromContext(ctx)) } : undefined
    const [page, unseenIds] = await Promise.all([listGeneralThreads(ctx, agentId, before, origin, routine, filed), unseenConversationIds(ctx, agentId)])
    return unseenIds ? { ...page, threads: page.threads.map(thread => ({ ...thread, unseen: unseenIds.has(thread.id) })) } : page
}
