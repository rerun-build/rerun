import { reportBestEffortFailure, type ThreadFolder } from '@rerun/contracts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import type { Caller } from '@/api/client'
import { createThreadFolder, deleteThreadFolder, fetchThreadFolders, fileConversation, renameThreadFolder } from '@/api/thread-folders'

export type ThreadFolderBook = {
    available: boolean
    folders: ThreadFolder[]
    // The folder each filed conversation sits in.
    filedIn: ReadonlyMap<string, string>
    create: (parentId: string | null, name: string) => Promise<ThreadFolder | null>
    rename: (id: string, name: string) => void
    remove: (id: string) => void
    file: (conversationId: string, folderId: string | null) => void
}

type Read = { agentId: string; available: boolean; folders: ThreadFolder[] }

/**
 * The folders the person sorts a coworker's conversations into, read each time the panel opens and,
 * while it is open, each time `members` (the conversations the list holds) changes: one archived,
 * deleted or filed elsewhere leaves its folder's count. What is done here shows at once and comes
 * back if the hub refuses it. A hub or an engine that keeps no folders leaves the panel as it was.
 */
export function useThreadFolders(caller: Caller | null, agentId: string, opened: boolean, members: string): ThreadFolderBook {
    const t = useTranslations('mobileChat.panel.folders')
    const tCommon = useTranslations('mobileCommon')
    const [read, setRead] = useState<Read | null>(null)
    // Read when the panel opens: a token refreshed meanwhile is not a new list.
    const callerRef = useRef(caller)
    useEffect(() => {
        callerRef.current = caller
    })
    useEffect(() => {
        const asker = callerRef.current
        if (!opened || !asker) return
        let alive = true
        fetchThreadFolders(asker, agentId)
            .then(folders => alive && setRead({ agentId, ...folders }))
            .catch(err => reportBestEffortFailure(err, 'thread folders not read', { agentId }))
        return () => {
            alive = false
        }
    }, [opened, agentId, members])

    const current = read?.agentId === agentId ? read : null
    const folders = useMemo(() => current?.folders ?? [], [current])
    const filedIn = useMemo(() => new Map(folders.flatMap(folder => folder.conversationIds.map(id => [id, folder.id] as const))), [folders])

    const change = useCallback((next: (folders: ThreadFolder[]) => ThreadFolder[]) => setRead(previous => (previous ? { ...previous, folders: next(previous.folders) } : previous)), [])
    const refused = useCallback(
        (before: ThreadFolder[]) => (err: unknown) => {
            change(() => before)
            Alert.alert(t('failed'), err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'))
        },
        [change, t, tCommon]
    )

    const create = async (parentId: string | null, name: string) => {
        const asker = callerRef.current
        if (!asker) return null
        try {
            const folder = await createThreadFolder(asker, agentId, name, parentId)
            change(list => [...list, folder])
            return folder
        } catch (err) {
            refused(folders)(err)
            return null
        }
    }
    const rename = (id: string, name: string) => {
        const asker = callerRef.current
        if (!asker) return
        const before = folders
        change(list => list.map(folder => (folder.id === id ? { ...folder, name } : folder)))
        renameThreadFolder(asker, agentId, id, name).catch(refused(before))
    }
    const remove = (id: string) => {
        const asker = callerRef.current
        if (!asker) return
        const before = folders
        change(list => list.filter(folder => folder.id !== id && folder.parentId !== id))
        deleteThreadFolder(asker, agentId, id).catch(refused(before))
    }
    const file = (conversationId: string, folderId: string | null) => {
        const asker = callerRef.current
        if (!asker || filedIn.get(conversationId) === (folderId ?? undefined)) return
        const before = folders
        change(list =>
            list.map(folder => {
                const kept = folder.conversationIds.filter(id => id !== conversationId)
                const conversationIds = folder.id === folderId ? [...kept, conversationId] : kept
                return { ...folder, conversationIds, count: conversationIds.length }
            })
        )
        fileConversation(asker, agentId, conversationId, folderId).catch(refused(before))
    }

    return { available: current?.available ?? false, folders, filedIn, create, rename, remove, file }
}
