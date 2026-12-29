'use client'

import { useEffect, useMemo, useState } from 'react'
import { toast as notify } from 'sonner'

import { createThreadFolderAction, deleteThreadFolderAction, listThreadFoldersAction, renameThreadFolderAction } from '@/app/api/_actions/thread-folders.actions'
import type { ThreadFolder, ThreadFolders } from '@rerun/contracts'

/**
 * The folders the person sorts a coworker's conversations into, read again with `readCount`. A
 * rename or a deletion shows at once and comes back if the hub refuses it.
 */
export function useThreadFolders(agentId: string, readCount: number) {
    const [read, setRead] = useState<{ agentId: string; folders: ThreadFolders } | null>(null)
    useEffect(() => {
        let alive = true
        listThreadFoldersAction(agentId).then(folders => alive && setRead({ agentId, folders }))
        return () => {
            alive = false
        }
    }, [agentId, readCount])
    const current = read?.agentId === agentId ? read.folders : null
    const folders = useMemo(() => current?.folders ?? [], [current])
    // The folder each filed conversation sits in, for a list that did not ask where its threads are (a search).
    const folderOf = useMemo<ReadonlyMap<string, string>>(() => new Map(folders.flatMap(folder => folder.conversationIds.map(id => [id, folder.id] as const))), [folders])

    const change = (next: (folders: ThreadFolder[]) => ThreadFolder[]) => setRead(previous => (previous ? { ...previous, folders: { ...previous.folders, folders: next(previous.folders.folders) } } : previous))
    const undoOnRefusal = async (done: Promise<{ ok: true } | { ok: false; error: string }>, before: ThreadFolder[]) => {
        const result = await done
        if (result.ok) return true
        change(() => before)
        notify.error(result.error)
        return false
    }

    const create = async (parentId: string | null, name: string): Promise<ThreadFolder | null> => {
        const result = await createThreadFolderAction(agentId, name, parentId)
        if (!result.ok) {
            notify.error(result.error)
            return null
        }
        change(list => [...list, result.folder])
        return result.folder
    }
    const rename = (id: string, name: string) => {
        const before = folders
        change(list => list.map(folder => (folder.id === id ? { ...folder, name } : folder)))
        return undoOnRefusal(renameThreadFolderAction(agentId, id, name), before)
    }
    // Its sub-folders go with it.
    const remove = (id: string) => {
        const before = folders
        change(list => list.filter(folder => folder.id !== id && folder.parentId !== id))
        return undoOnRefusal(deleteThreadFolderAction(agentId, id), before)
    }
    // A conversation left one folder for another: the counts follow before the hub answers.
    const moved = (conversationId: string, to: string | null) =>
        change(list =>
            list.map(folder => {
                const kept = folder.conversationIds.filter(id => id !== conversationId)
                const conversationIds = folder.id === to ? [...kept, conversationId] : kept
                return { ...folder, conversationIds, count: conversationIds.length }
            })
        )

    return { available: current?.available ?? false, folders, folderOf, create, rename, remove, moved }
}
