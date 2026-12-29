import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm'
import { THREAD_FOLDER_DEPTH_MAX, type EngineThreadFolder } from '@rerun/contracts'
import { getSystemDb } from '../systemDb.js'
import { sessions, threadFolders, type ThreadFolderRow } from '../schema.js'
import { newId, nowIso } from '../../lib/ids.js'

// Whose folders: a member's own, or null for those every member of a shared coworker sees.
export type FolderOwner = string | null

export type FolderWrite = { ok: true; folder: EngineThreadFolder } | { ok: false; reason: 'not_found' | 'too_deep' }

const ownedBy = (owner: FolderOwner) => (owner ? eq(threadFolders.ownerUserId, owner) : isNull(threadFolders.ownerUserId))

async function findFolder(agentId: string, owner: FolderOwner, id: string): Promise<ThreadFolderRow | undefined> {
    const { db } = await getSystemDb(agentId)
    const rows = await db.select().from(threadFolders).where(and(eq(threadFolders.id, id), ownedBy(owner))).limit(1)
    return rows[0]
}

// How far below the top a folder sits: 0 at the top.
async function depthOf(agentId: string, owner: FolderOwner, folder: ThreadFolderRow): Promise<number> {
    let depth = 0
    let parentId = folder.parentId
    while (parentId && depth < THREAD_FOLDER_DEPTH_MAX) {
        const parent = await findFolder(agentId, owner, parentId)
        if (!parent) break
        depth++
        parentId = parent.parentId
    }
    return depth
}

export async function listThreadFolders(agentId: string, owner: FolderOwner): Promise<EngineThreadFolder[]> {
    const { db } = await getSystemDb(agentId)
    const folders = await db.select().from(threadFolders).where(ownedBy(owner))
    if (folders.length === 0) return []
    const filed = await db
        .select({ id: sessions.id, folderId: sessions.folderId })
        .from(sessions)
        .where(and(isNotNull(sessions.folderId), inArray(sessions.folderId, folders.map(folder => folder.id))))
    return folders.map(folder => ({ id: folder.id, name: folder.name, parentId: folder.parentId, sessionIds: filed.filter(row => row.folderId === folder.id).map(row => row.id) }))
}

export async function createThreadFolder(agentId: string, owner: FolderOwner, name: string, parentId: string | null): Promise<FolderWrite> {
    if (parentId) {
        const parent = await findFolder(agentId, owner, parentId)
        if (!parent) return { ok: false, reason: 'not_found' }
        if ((await depthOf(agentId, owner, parent)) + 1 >= THREAD_FOLDER_DEPTH_MAX) return { ok: false, reason: 'too_deep' }
    }
    const now = nowIso()
    const row: ThreadFolderRow = { id: newId(), ownerUserId: owner, parentId, name, createdAt: now, updatedAt: now }
    const { db } = await getSystemDb(agentId)
    await db.insert(threadFolders).values(row)
    return { ok: true, folder: { id: row.id, name, parentId, sessionIds: [] } }
}

export async function renameThreadFolder(agentId: string, owner: FolderOwner, id: string, name: string): Promise<boolean> {
    const { db } = await getSystemDb(agentId)
    const rows = await db.update(threadFolders).set({ name, updatedAt: nowIso() }).where(and(eq(threadFolders.id, id), ownedBy(owner))).returning({ id: threadFolders.id })
    return rows.length > 0
}

// The folder goes with its sub-folders; the conversations they held go back to where they came from.
export async function deleteThreadFolder(agentId: string, owner: FolderOwner, id: string): Promise<boolean> {
    if (!(await findFolder(agentId, owner, id))) return false
    const { client } = await getSystemDb(agentId)
    // One batch is one transaction: no conversation is left filed in a folder that is gone.
    await client.batch(
        [
            { sql: 'UPDATE sessions SET folder_id = NULL WHERE folder_id IN (SELECT id FROM thread_folders WHERE id = ? OR parent_id = ?)', args: [id, id] },
            { sql: 'DELETE FROM thread_folders WHERE id = ? OR parent_id = ?', args: [id, id] },
        ],
        'write'
    )
    return true
}

// Files a conversation of the coworker in one of the owner's folders, or takes it out with null.
export async function fileConversation(agentId: string, owner: FolderOwner, sessionId: string, folderId: string | null): Promise<'ok' | 'session_not_found' | 'folder_not_found'> {
    if (folderId && !(await findFolder(agentId, owner, folderId))) return 'folder_not_found'
    const { db } = await getSystemDb(agentId)
    const rows = await db
        .update(sessions)
        .set({ folderId })
        .where(and(eq(sessions.id, sessionId), eq(sessions.agentId, agentId)))
        .returning({ id: sessions.id })
    return rows.length > 0 ? 'ok' : 'session_not_found'
}
