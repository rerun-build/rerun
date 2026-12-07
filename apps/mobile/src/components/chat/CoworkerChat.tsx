import { hubPath, mobilePages, type AgentView } from '@rerun/contracts'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'

import { fetchAgentView } from '@/api/chat'
import { markInboxRead } from '@/api/inbox'
import { useAuth } from '@/auth/AuthProvider'
import { coworkerEndpoints } from '@/chat/endpoints'
import { useChatBack } from '@/components/layout/useChatBack'
import { environment } from '@/config/environment'
import { useHub } from '@/data/hub-store'
import { coworkerScreenPart } from '@/data/local-cache'
import { useAgentModels } from '@/data/useAgentModels'
import { useTheme } from '@/theme/theme'

import { ChatHeader } from './ChatHeader'
import { ConversationPagePlaceholder } from './ConversationSkeleton'
import { generalPaneKey } from './conversation-pages'
import { stateOf } from './conversation-sections'
import { ConversationPane, type ChatCoworker } from './ConversationPane'
import type { StartedBy } from './origins/StartedByBanner'
import { ResumeChatPill } from './ResumeChatPill'
import { waitingThreadCount } from './threads/general-threads'
import { opensGeneral, useThreadNavigation } from './threads/thread-navigation'
import { useGeneralThreads } from './threads/useGeneralThreads'
import { useConversationArchive } from './useConversationArchive'
import { useConversationRename } from './useConversationRename'
import { useCoworkerConversations } from './useCoworkerConversations'
import { useOpenChats } from './useOpenChats'

function coworkerOf(agentId: string, view: AgentView | null): ChatCoworker {
    const agent = view?.agent
    return { id: agentId, kind: 'coworker', name: agent?.name ?? '', role: agent?.description ?? '', status: agent?.disabledAt ? 'offline' : (agent?.status ?? 'idle') }
}

/**
 * One screen of a coworker: its General, with its threads hanging between the messages, or one of
 * those threads, pushed on top of it. `sessionId` is `general` (or the General's id), a thread, or
 * null for a new thread: the first send creates it and the route learns its id.
 */
export function CoworkerChat({ agentId, sessionId, knownGeneralId = null, focusMessageId }: { agentId: string; sessionId: string | null; knownGeneralId?: string | null; focusMessageId?: string }) {
    const theme = useTheme()
    const chatBack = useChatBack()
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const caller = accessToken && workspaceId !== undefined ? { accessToken, workspaceId } : null
    // The header opens on what the last visit read: name and title are there before the hub answers.
    const persistedView = useMemo(() => (workspaceId === undefined ? undefined : coworkerScreenPart(workspaceId, agentId, 'view')), [workspaceId, agentId])
    const viewRead = useHub(caller ? `view:${caller.workspaceId}:${agentId}` : null, () => fetchAgentView(caller!, agentId), { persisted: persistedView })
    const { models } = useAgentModels(agentId)
    const view = viewRead.value
    const { conversations: listed, loaded: conversationsLoaded, fresh: conversationsFresh, reload: loadConversations } = useCoworkerConversations(agentId)
    const { titled, rename } = useConversationRename(loadConversations)
    const conversations = useMemo(() => listed.map(titled), [listed, titled])
    const coworker = coworkerOf(agentId, view)
    const generalId = conversations.find(conversation => conversation.kind === 'general')?.id ?? knownGeneralId
    // Opened as General, it stays General when its first send gives it an id the list does not say yet.
    const [openedAsGeneral] = useState(() => opensGeneral(sessionId, knownGeneralId))
    const general = openedAsGeneral || (sessionId !== null && sessionId === generalId)
    const [bornId, setBornId] = useState<string | null>(null)
    const conversationId = general ? generalId : (sessionId ?? bornId)
    const conversation = conversationId ? conversations.find(item => item.id === conversationId) : undefined
    const { resume, select: pickChat, dismiss: dismissResume, settle: settleResume } = useOpenChats(agentId, { openedOn: general ? null : conversationId, activeId: general ? null : (conversationId ?? undefined) })
    const generalThreads = useGeneralThreads(caller, agentId, conversations)
    const { openThread, backToGeneral } = useThreadNavigation(agentId, generalId)

    // Read again when the screen comes back on a new name. The first focus is the opening, which the
    // read above already covers.
    const focusedBefore = useRef(false)
    const reloadView = viewRead.reload
    useFocusEffect(
        useCallback(() => {
            if (!focusedBefore.current) {
                focusedBefore.current = true
                return
            }
            reloadView()
        }, [reloadView])
    )

    // On screen is read: a finished run leaves Unread once it is opened. Only an Unread one: the
    // inbox's read also sends a waiting conversation back to idle.
    const unseen = !!conversation && stateOf(conversation) === 'new'
    useEffect(() => {
        if (!unseen || !conversationId || !accessToken || !workspaceId) return
        markInboxRead({ accessToken, workspaceId }, [conversationId])
            .then(loadConversations)
            .catch(() => {})
    }, [unseen, conversationId, accessToken, workspaceId, loadConversations])

    const threadArchive = useConversationArchive({ onGone: backToGeneral, reload: loadConversations })

    // A new thread born from its first send: the route takes its id, the list names it, and the
    // person's other devices learn it is the one picked.
    const onThreadCreated = useCallback(
        (id: string) => {
            setBornId(id)
            pickChat(id)
            router.setParams({ id })
            loadConversations()
        },
        [pickChat, loadConversations]
    )

    const [bornGeneralId, setBornGeneralId] = useState<string | null>(null)
    const onGeneralCreated = useCallback(
        (id: string) => {
            setBornGeneralId(id)
            loadConversations()
        },
        [loadConversations]
    )

    const continueResume = (id: string) => {
        settleResume()
        openThread(id)
    }

    const startedBy: StartedBy | null = conversation?.originAgentName ? { agentId: conversation.originAgentId ?? null, name: conversation.originAgentName } : null
    const threadId = general ? null : conversationId

    return (
        <View style={{ flex: 1, backgroundColor: theme.background }}>
            {general && !generalId && !conversationsLoaded ? (
                <ConversationPagePlaceholder />
            ) : (
                <ConversationPane
                    key={openedAsGeneral ? generalPaneKey(generalId, bornGeneralId) : 'thread'}
                    coworker={coworker}
                    makeEndpoints={() => coworkerEndpoints(agentId, { general })}
                    initialSessionId={general ? generalId : sessionId}
                    onSessionCreated={general ? onGeneralCreated : onThreadCreated}
                    models={models}
                    status={conversation?.status ?? null}
                    limitResumesAt={conversation?.limitResumesAt ?? null}
                    updatedAt={conversationsFresh ? (conversation?.updatedAt ?? null) : null}
                    onStatusChange={loadConversations}
                    webUrl={`${environment.apiUrl}${hubPath(mobilePages.webApp, {}, { agent: agentId })}`}
                    startedBy={startedBy}
                    threadFeed={general ? generalThreads : undefined}
                    onOpenThread={openThread}
                    aboveComposer={general && resume ? <ResumeChatPill resume={resume} onContinue={continueResume} onDismiss={dismissResume} /> : undefined}
                    focusMessageId={focusMessageId}
                />
            )}
            <ChatHeader
                coworker={coworker}
                conversation={general ? { kind: 'general' } : { kind: 'thread', title: conversation?.title ?? null, loading: !!sessionId && !conversation && !conversationsLoaded }}
                running={conversation?.status === 'working'}
                onBack={general ? chatBack : backToGeneral}
                onOpenDetails={() => router.push({ pathname: '/coworker/[id]', params: { id: agentId, name: coworker.name } })}
                threads={general ? { waiting: waitingThreadCount(generalThreads.threads), onOpen: () => router.push({ pathname: '/threads', params: { to: agentId, name: coworker.name } }) } : undefined}
                onRenameSession={threadId ? () => rename(threadId, conversation?.title ?? null) : undefined}
                onArchiveSession={threadId ? () => threadArchive.archive(threadId) : undefined}
                onDeleteSession={threadId ? () => threadArchive.remove(threadId) : undefined}
            />
        </View>
    )
}
