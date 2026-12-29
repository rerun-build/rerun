import { isRunOf, reportBestEffortFailure, type Conversation, type ConversationHit, type ThreadRoutine } from '@rerun/contracts'
import { router } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'use-intl'

import { fetchThreadPlaces } from '@/api/chat'
import { searchConversations } from '@/api/search'
import { useCaller } from '@/auth/useCaller'
import { useOptionalSide } from '@/components/layout/SideShell'

import type { ConversationActions } from './ConversationLongPress'
import type { MarkAllReadProps } from './MarkAllRead'
import { placesHeld, type ThreadItem } from './general-threads'
import { byLastUse } from './conversation-panel'
import { NEW_THREAD, threadHref } from './thread-navigation'
import { FolderView } from './ThreadFolders'
import { PanelRow, RoutineView, ShowOlder, ThreadsPanel } from './ThreadsPanel'
import { useGeneralThreads, type FilteredThreadFeed } from './useGeneralThreads'
import { useThreadFolders, type ThreadFolderBook } from './useThreadFolders'

const threadOfHit = (hit: ConversationHit): ThreadItem => ({ id: hit.id, title: hit.title, status: hit.status, source: 'dashboard', updatedAt: hit.updatedAt, automationName: null, outcome: null, originAgentName: null, createdAt: hit.updatedAt })

// The routines and triggers of the coworker, read once the panel first opens. When the hub could not
// count them (a hub older than them, no network), those the list holds, with the runs it holds.
function useRoutines(agentId: string, opened: boolean, threads: readonly ThreadItem[]): ThreadRoutine[] {
    const caller = useCaller()
    const [routines, setRoutines] = useState<ThreadRoutine[] | 'failed'>([])
    // Read when the panel opens: a token refreshed meanwhile is not a new list.
    const callerRef = useRef(caller)
    useEffect(() => {
        callerRef.current = caller
    })
    const [asked, setAsked] = useState(false)
    if (opened && !asked) setAsked(true)
    useEffect(() => {
        const asker = callerRef.current
        if (!asked || !asker) return
        let alive = true
        fetchThreadPlaces(asker, agentId)
            .then(places => alive && setRoutines(places.routines))
            .catch(err => {
                reportBestEffortFailure(err, 'thread places not read', { agentId })
                if (alive) setRoutines('failed')
            })
        return () => {
            alive = false
        }
    }, [asked, agentId])
    if (routines !== 'failed') return routines
    return placesHeld(threads).routines.map(routine => ({ ...routine, runs: threads.filter(thread => isRunOf(thread, routine)).length }))
}

type ConversationsPanelProps = {
    agentId: string
    // The coworker the conversations are with, under the title.
    name: string
    feed: FilteredThreadFeed
    // The coworker's conversations as the screen follows them, under the runs of a routine read from the hub.
    listed: { conversations: readonly Conversation[]; complete: boolean }
    generalId: string | null
    // The conversation on screen, General being none.
    currentId: string | null
    actions: ConversationActions
    // What waits on the person in these conversations, and setting it all aside.
    markAllRead?: MarkAllReadProps
}

// The coworker's conversations, pulled in from the side of its chat. A pick closes the panel and opens
// it: over General, or in place of the conversation on screen.
type RoutinePanelProps = { agentId: string; routine: ThreadRoutine; listed: ConversationsPanelProps['listed']; filedIn: ReadonlyMap<string, string>; currentId: string | null; onOpen: (threadId: string) => void; actions: ConversationActions; onBack: () => void }

// The runs of one routine, read from the hub a page at a time: the list on screen may hold none of them.
function RoutinePanel({ agentId, routine, listed, filedIn, currentId, onOpen, actions, onBack }: RoutinePanelProps) {
    const caller = useCaller()
    const feed = useGeneralThreads(caller, agentId, listed.conversations, listed.complete, { routine: { name: routine.name, byTitle: routine.byTitle } })
    return <RoutineView routine={routine} threads={feed.threads.filter(thread => !filedIn.has(thread.id))} settled={feed.settled} olderLeft={feed.olderLeft} loadingOlder={feed.loadingOlder} onLoadOlder={() => void feed.loadOlder()} currentId={currentId} onOpen={onOpen} actions={actions} onBack={onBack} />
}

type FolderPanelProps = { agentId: string; folderId: string; book: ThreadFolderBook; listed: ConversationsPanelProps['listed']; currentId: string | null; onOpen: (threadId: string) => void; actions: ConversationActions; onOpenFolder: (folderId: string | null) => void }

// The conversations of one folder, read from the hub a page at a time when the list on screen is not all of them.
function FolderPanel({ agentId, folderId, book, listed, currentId, onOpen, actions, onOpenFolder }: FolderPanelProps) {
    const caller = useCaller()
    const feed = useGeneralThreads(caller, agentId, listed.conversations, listed.complete, { folder: folderId }, book.filedIn)
    // A page read from the hub keeps the folder of when it was read: a conversation taken out since leaves here.
    const threads = feed.threads.filter(thread => book.filedIn.get(thread.id) === folderId).sort(byLastUse)
    const rows = (
        <>
            {threads.map(thread => (
                <PanelRow key={thread.id} thread={thread} current={thread.id === currentId} withTime query="" onOpen={onOpen} actions={actions} />
            ))}
            {feed.olderLeft && feed.settled && <ShowOlder loading={feed.loadingOlder} onPress={() => void feed.loadOlder()} />}
        </>
    )
    return <FolderView folderId={folderId} actions={book} rows={rows} empty={feed.settled && threads.length === 0} onOpen={onOpenFolder} />
}

export function ConversationsPanel({ agentId, name, feed, listed, generalId, currentId, actions, markAllRead }: ConversationsPanelProps) {
    const t = useTranslations('mobileChat.panel')
    const side = useOptionalSide()
    const caller = useCaller()
    const routines = useRoutines(agentId, side?.open ?? false, feed.threads)
    const [routine, setRoutine] = useState<ThreadRoutine | null>(null)
    const members = useMemo(() => listed.conversations.map(conversation => conversation.id).join(','), [listed.conversations])
    const book = useThreadFolders(caller, agentId, side?.open ?? false, members)
    const [folderId, setFolderId] = useState<string | null>(null)
    // A folder deleted while it is open leaves the list on screen.
    const openFolder = folderId && book.folders.some(folder => folder.id === folderId) ? folderId : null
    const panelActions: ConversationActions = book.available ? { ...actions, folders: book } : actions
    // A filed conversation sits in its folder only.
    const threads = book.available ? feed.threads.filter(thread => !book.filedIn.has(thread.id)) : feed.threads

    const open = (id: string) => {
        side?.hide()
        const href = threadHref(agentId, id)
        if (currentId) router.replace(href)
        else router.push(href)
    }

    const search = useCallback(async (query: string) => {
        if (!caller) return []
        const hits = await searchConversations(caller, query, agentId)
        return hits.filter(hit => hit.id !== generalId).map(threadOfHit)
    }, [caller, agentId, generalId])

    if (openFolder) return <FolderPanel agentId={agentId} folderId={openFolder} book={book} listed={listed} currentId={currentId} onOpen={open} actions={panelActions} onOpenFolder={setFolderId} />
    if (routine) return <RoutinePanel agentId={agentId} routine={routine} listed={listed} filedIn={book.filedIn} currentId={currentId} onOpen={open} actions={panelActions} onBack={() => setRoutine(null)} />

    return (
        <ThreadsPanel
            title={t('title')}
            caption={name}
            threads={threads}
            routines={routines}
            currentId={currentId}
            onOpen={open}
            onNew={() => open(NEW_THREAD)}
            onOpenRoutine={setRoutine}
            onOpenFolder={setFolderId}
            actions={panelActions}
            olderLeft={feed.olderLeft}
            loadingOlder={feed.loadingOlder}
            onLoadOlder={() => void feed.loadOlder()}
            search={search}
            markAllRead={markAllRead}
        />
    )
}
