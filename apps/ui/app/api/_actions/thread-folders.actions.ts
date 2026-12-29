'use server'

import { createThreadFolderSchema, fileConversationSchema, renameThreadFolderSchema, type ThreadFolder, type ThreadFolders } from '@rerun/contracts'
import { createThreadFolder, deleteThreadFolder, fileThread, FOLDERS_READ_MS, listThreadFolders, renameThreadFolder } from '@/app/api/_services/thread-folders.service'
import { ApiError } from '@/lib/api-error'
import { fallbackAfter } from '@/lib/fallback-after'
import { failure, failureOf, type ActionFailure } from '@/lib/i18n/action-error'

type Done<T = object> = ({ ok: true } & T) | ActionFailure

const refused = (err: unknown): ActionFailure => (err instanceof ApiError && err.code ? failure(err.code) : failureOf(err))

// Unavailable when nothing could be read in time: the list then shows no folder section.
export async function listThreadFoldersAction(agentId: string): Promise<ThreadFolders> {
    return fallbackAfter(listThreadFolders(agentId), { folders: [], available: false }, FOLDERS_READ_MS)
}

export async function createThreadFolderAction(agentId: string, name: string, parentId: string | null): Promise<Done<{ folder: ThreadFolder }>> {
    try {
        return { ok: true, folder: await createThreadFolder(agentId, createThreadFolderSchema.parse({ name, parentId })) }
    } catch (err) {
        return refused(err)
    }
}

export async function renameThreadFolderAction(agentId: string, folderId: string, name: string): Promise<Done> {
    try {
        await renameThreadFolder(agentId, folderId, renameThreadFolderSchema.parse({ name }).name)
        return { ok: true }
    } catch (err) {
        return refused(err)
    }
}

export async function deleteThreadFolderAction(agentId: string, folderId: string): Promise<Done> {
    try {
        await deleteThreadFolder(agentId, folderId)
        return { ok: true }
    } catch (err) {
        return refused(err)
    }
}

// `sessionId`: the hub's row of the conversation; null takes it out of its folder.
export async function fileThreadAction(agentId: string, sessionId: string, folderId: string | null): Promise<Done> {
    try {
        await fileThread(agentId, sessionId, fileConversationSchema.parse({ folderId }).folderId)
        return { ok: true }
    } catch (err) {
        return refused(err)
    }
}
