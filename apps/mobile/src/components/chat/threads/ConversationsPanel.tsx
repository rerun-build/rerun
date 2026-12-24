import { isRunOf, reportBestEffortFailure, type Conversation, type ConversationHit, type ThreadRoutine } from '@rerun/contracts'
import { router } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'use-intl'

import { fetchThreadPlaces } from '@/api/chat'
import { searchConversations } from '@/api/search'
import { useCaller } from '@/auth/useCaller'
import { useOptionalSide } from '@/components/layout/SideShell'

import type { ConversationActions } from './ConversationLongPress'
import type { MarkAllReadProps } from './MarkAllRead'
import { placesHeld, type ThreadItem } from './general-threads'
import { NEW_THREAD, threadHref } from './thread-navigation'
import { RoutineView, ThreadsPanel } from './ThreadsPanel'
import { useGeneralThreads, type FilteredThreadFeed } from './useGeneralThreads'

const threadOfHit = (hit: ConversationHit): ThreadItem => ({ id: hit.id, title: hit.title, status: hit.status, source: 'dashboard', automationName: null, outcome: null, originAgentName: null, createdAt: hit.updatedAt })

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
type RoutinePanelProps = { agentId: string; routine: ThreadRoutine; listed: ConversationsPanelProps['listed']; currentId: string | null; onOpen: (threadId: string) => void; actions: ConversationActions; onBack: () => void }

// The runs of one routine, read from the hub a page at a time: the list on screen may hold none of them.
function RoutinePanel({ agentId, routine, listed, currentId, onOpen, actions, onBack }: RoutinePanelProps) {
    const caller = useCaller()
    const feed = useGeneralThreads(caller, agentId, listed.conversations, listed.complete, { routine: { name: routine.name, byTitle: routine.byTitle } })
    return <RoutineView routine={routine} threads={feed.threads} settled={feed.settled} olderLeft={feed.olderLeft} loadingOlder={feed.loadingOlder} onLoadOlder={() => void feed.loadOlder()} currentId={currentId} onOpen={onOpen} actions={actions} onBack={onBack} />
}

export function ConversationsPanel({ agentId, name, feed, listed, generalId, currentId, actions, markAllRead }: ConversationsPanelProps) {
    const t = useTranslations('mobileChat.panel')
    const side = useOptionalSide()
    const caller = useCaller()
    const routines = useRoutines(agentId, side?.open ?? false, feed.threads)
    const [routine, setRoutine] = useState<ThreadRoutine | null>(null)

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

    if (routine) return <RoutinePanel agentId={agentId} routine={routine} listed={listed} currentId={currentId} onOpen={open} actions={actions} onBack={() => setRoutine(null)} />

    return (
        <ThreadsPanel
            title={t('title')}
            caption={name}
            threads={feed.threads}
            routines={routines}
            currentId={currentId}
            onOpen={open}
            onNew={() => open(NEW_THREAD)}
            onOpenRoutine={setRoutine}
            actions={actions}
            olderLeft={feed.olderLeft}
            loadingOlder={feed.loadingOlder}
            onLoadOlder={() => void feed.loadOlder()}
            search={search}
            markAllRead={markAllRead}
        />
    )
}
