import { engineThreadFolderSchema, engineThreadFoldersSchema, type EngineThreadFolder } from '@rerun/contracts'

import type { EngineConnection } from '../types'
import { request } from './http'

// `owner`: the member whose folders these are, null for those every member of the coworker shares.
const ownerQuery = (owner: string | null) => (owner ? `?owner=${encodeURIComponent(owner)}` : '')
const foldersPath = (agentId: string, owner: string | null, rest = '') => `/agents/${encodeURIComponent(agentId)}/thread-folders${rest}${ownerQuery(owner)}`

export async function listThreadFolders(conn: EngineConnection, agentId: string, owner: string | null): Promise<EngineThreadFolder[]> {
    return request(conn, foldersPath(agentId, owner), { method: 'GET' }, data => engineThreadFoldersSchema.parse(data).folders)
}

export async function createThreadFolder(conn: EngineConnection, agentId: string, owner: string | null, folder: { name: string; parentId: string | null }): Promise<EngineThreadFolder> {
    return request(conn, foldersPath(agentId, owner), { method: 'POST', body: JSON.stringify(folder) }, data => engineThreadFolderSchema.parse(data))
}

export async function renameThreadFolder(conn: EngineConnection, agentId: string, owner: string | null, folderId: string, name: string): Promise<void> {
    await request(conn, foldersPath(agentId, owner, `/${encodeURIComponent(folderId)}`), { method: 'PATCH', body: JSON.stringify({ name }) }, () => undefined)
}

export async function deleteThreadFolder(conn: EngineConnection, agentId: string, owner: string | null, folderId: string): Promise<void> {
    await request(conn, foldersPath(agentId, owner, `/${encodeURIComponent(folderId)}`), { method: 'DELETE' }, () => undefined)
}

export async function fileConversation(conn: EngineConnection, agentId: string, owner: string | null, sessionId: string, folderId: string | null): Promise<void> {
    const path = `/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}/folder${ownerQuery(owner)}`
    await request(conn, path, { method: 'PUT', body: JSON.stringify({ folderId }) }, () => undefined)
}
