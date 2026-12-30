import { actorFromContext, assertAgentAccess, type Actor } from '@/app/api/_auth/access'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { NOT_ARCHIVED, originsById, ownerFilterOf } from '@/app/api/_services/session-history.service'
import { isFolderNone, readFolderPage, readUntilFull, threadsOfFolder, type FolderRead } from '@/lib/chat/filed-threads'
import { routineFilter } from '@/lib/chat/history-filter'
import type { SessionSource } from '@/lib/engine/types'
import { sourcesOfThreadOrigin, THREAD_PAGE_SIZE, type GeneralThreadPage, type RoutineRef, type ThreadOrigin, type ThreadPage } from '@rerun/contracts'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'

const THREAD_COLUMNS = ['id', 'engine_session_id', 'title', 'status', 'source', 'created_at', 'updated_at', 'origin_agent_id', 'automation_name', 'outcome', 'first_message'] as const

type ThreadOfPage = ThreadPage['threads'][number] & { engineSessionId: string }

// The threads General hangs under its messages, newest first. Read from Supabase alone: the engine
// mirrors every conversation it opens on its own (`agent.session.created`), and the live state
// comes from the board store, so there is nothing to ask the Box for here. `filed`: the threads of one
// folder, or of none, with where each filed thread sits (`thread-folders.service.ts`).
export async function listAgentThreads(agentId: string, actor?: Actor, before?: string, origin?: ThreadOrigin, routine?: RoutineRef, filed?: FolderRead): Promise<ThreadPage> {
    const { actor: caller, agent } = await assertAgentAccess(agentId, 'use', actor)
    const owner = ownerFilterOf(agent, caller)
    if (!owner) return { threads: [], before: null }
    const readPage = async (cursor: string | undefined, engineSessionIds?: string[]) => {
        const { data, error } = await selectMany(createServiceRoleClient(), 'sessions', THREAD_COLUMNS, { agent_id: agent.id, kind: 'thread', ...NOT_ARCHIVED, ...owner.filter, source: origin ? sourcesOfThreadOrigin(origin) : undefined, created_at: cursor ? { lte: cursor } : undefined, ...routineFilter(routine), engine_session_id: engineSessionIds }, { column: 'created_at', ascending: false }, THREAD_PAGE_SIZE)
        if (error) throw error
        const rows = data ?? []
        const items: ThreadOfPage[] = rows.map(row => ({
            id: row.id,
            engineSessionId: row.engine_session_id,
            title: row.title,
            status: row.status,
            source: (row.source ?? 'dashboard') as SessionSource,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            originAgentId: row.origin_agent_id,
            automationName: row.automation_name,
            outcome: row.outcome,
            firstMessage: row.first_message,
        }))
        return { items, before: rows.length === THREAD_PAGE_SIZE ? rows[rows.length - 1].created_at : null }
    }
    const page = await (!filed
        ? readPage(before)
        : isFolderNone(filed.folder)
          ? readUntilFull(readPage, thread => !filed.folderOf.has(thread.engineSessionId), thread => thread.id, THREAD_PAGE_SIZE, before)
          : readFolderPage(threadsOfFolder(filed.folderOf, filed.folder), chunk => readPage(before, chunk), thread => thread.createdAt, THREAD_PAGE_SIZE))
    const threads = page.items.map(({ engineSessionId, ...thread }) => (filed ? { ...thread, folderId: filed.folderOf.get(engineSessionId) ?? null } : thread))
    return { threads, before: page.before }
}

// The threads of General as the app reads them, a page at a time, each with the address and
// the name of the coworker that opened it.
export async function listGeneralThreads(ctx: WorkspaceContext, agentId: string, before?: string, origin?: ThreadOrigin, routine?: RoutineRef, filed?: FolderRead): Promise<GeneralThreadPage> {
    const page = await listAgentThreads(agentId, actorFromContext(ctx), before, origin, routine, filed)
    const origins = await originsById(createServiceRoleClient(), [...new Set(page.threads.map(thread => thread.originAgentId).filter((id): id is string => !!id))])
    const threads = page.threads.map(thread => {
        const origin = thread.originAgentId ? origins.get(thread.originAgentId) : undefined
        return { ...thread, originAgentId: origin?.address ?? thread.originAgentId, originAgentName: origin?.name ?? null }
    })
    return { threads, before: page.before }
}
