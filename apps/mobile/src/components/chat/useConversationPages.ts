import type { ResumeChat } from '@rerun/contracts'
import { router } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { markInboxRead } from '@/api/inbox'
import { useAuth } from '@/auth/AuthProvider'

import type { HeaderConversation } from './ChatHeader'
import { GENERAL_PAGE_ID, generalPaneKey, pageOf } from './conversation-pages'
import { stateOf } from './conversation-sections'
import { waitingThreadCount } from './threads/general-threads'
import { opensGeneral, useThreadNavigation } from './threads/thread-navigation'
import { useGeneralThreads } from './threads/useGeneralThreads'
import { useConversationArchive } from './useConversationArchive'
import type { LiveConversations } from './useCoworkerConversations'
import { useConversationRename } from './useConversationRename'
import { useOpenChats } from './useOpenChats'

type PagesOptions = {
    agentId: string
    // The route's id: `general` or `last`, the General's own id, a thread, or null for a new thread.
    sessionId: string | null
    knownGeneralId?: string | null
    // The General's pane stays the one it opened with, even once the list names a General: it sends a
    // message of its own on opening, and mounted again it would send it twice.
    holdGeneralPane?: boolean
    // A coworker's General, every member's; the Chief of Staff's is the person's own.
    sharedGeneral?: boolean
}

/**
 * The pages of a chat, the same for a coworker and for the Chief of Staff: its General, with its
 * threads hanging between the messages, or one of those threads pushed on top of it. Which one the
 * route opens, the pane it mounts and what its first send names, the conversation picked on another
 * device, the header's thread actions, and the read of an unread conversation once it is on screen.
 */
export function useConversationPages(list: LiveConversations, { agentId, sessionId, knownGeneralId = null, holdGeneralPane = false, sharedGeneral = true }: PagesOptions) {
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const caller = accessToken && workspaceId !== undefined ? { accessToken, workspaceId } : null
    const { loaded, reload } = list
    const { titled, rename } = useConversationRename(reload)
    const conversations = useMemo(() => list.conversations.map(titled), [list.conversations, titled])
    const [openedAsGeneral] = useState(() => opensGeneral(sessionId, knownGeneralId))
    const [bornId, setBornId] = useState<string | null>(null)
    const [bornGeneralId, setBornGeneralId] = useState<string | null>(null)
    // A General the hub no longer names since the screen opened was reset, here or elsewhere: the id the
    // route carried is not it anymore.
    const generalNamed = conversations.some(item => item.kind === 'general')
    const routeGeneralId = loaded && list.fresh && !generalNamed ? null : knownGeneralId
    const { generalId, general, conversationId } = pageOf(conversations, { sessionId, knownGeneralId: routeGeneralId, openedAsGeneral, bornId })
    // Each time General goes, its pane mounts again empty, whichever key it had. Followed while rendering,
    // so the pane mounts once on its new key.
    const [restarts, setRestarts] = useState(0)
    const [seenGeneralId, setSeenGeneralId] = useState(generalId)
    if (generalId !== seenGeneralId) {
        setSeenGeneralId(generalId)
        if (seenGeneralId) setBornGeneralId(null)
        if (seenGeneralId && !generalId) setRestarts(count => count + 1)
    }
    const conversation = conversationId ? conversations.find(item => item.id === conversationId) : undefined
    const { resume, select: pickChat, dismiss: dismissResume, settle: settleResume } = useOpenChats(agentId, { openedOn: general ? null : conversationId, activeId: general ? null : (conversationId ?? undefined) })
    const generalThreads = useGeneralThreads(caller, agentId, conversations, list.complete)
    const { openThread, backToGeneral } = useThreadNavigation(agentId, generalId)
    const { forget } = generalThreads
    const threadGone = useCallback(
        (id: string) => {
            forget(id)
            backToGeneral()
        },
        [forget, backToGeneral]
    )
    const threadArchive = useConversationArchive({ onGone: threadGone, reload })

    // A refreshed token is not a new conversation on screen: it is not read again for it.
    const latestToken = useRef(accessToken)
    useEffect(() => {
        latestToken.current = accessToken
    }, [accessToken])

    // On screen is read: a finished run leaves Unread once it is opened. Only an Unread one: the
    // inbox's read also sends a waiting conversation back to idle.
    const unseen = !!conversation && stateOf(conversation) === 'new'
    useEffect(() => {
        const token = latestToken.current
        if (!unseen || !conversationId || !token || !workspaceId) return
        markInboxRead({ accessToken: token, workspaceId }, [conversationId])
            .then(reload)
            .catch(() => {})
    }, [unseen, conversationId, workspaceId, reload])

    // A new thread born from its first send: the route takes its id, the list names it, and the
    // person's other devices learn it is the one picked.
    const onThreadCreated = useCallback(
        (id: string) => {
            setBornId(id)
            pickChat(id)
            router.setParams({ id })
            reload()
        },
        [pickChat, reload]
    )

    const onGeneralCreated = useCallback(
        (id: string) => {
            setBornGeneralId(id)
            reload()
        },
        [reload]
    )

    const continueResume = (id: string) => {
        settleResume()
        openThread(id)
    }

    const threadId = general ? null : conversationId
    const header: HeaderConversation = general ? { kind: 'general' } : { kind: 'thread', title: conversation?.title ?? null, loading: !!sessionId && !conversation && !loaded }
    const resumeOffer: { resume: ResumeChat; onContinue: (id: string) => void; onDismiss: () => void } | null = general && resume ? { resume, onContinue: continueResume, onDismiss: dismissResume } : null

    return {
        general,
        generalId,
        conversation,
        // General has no id the app knows yet, and no list to say it has none: its page waits.
        waitingForGeneral: general && !generalId && !loaded,
        paneKey: !openedAsGeneral ? 'thread' : `${holdGeneralPane ? GENERAL_PAGE_ID : generalPaneKey(generalId, bornGeneralId)}${restarts ? `:${restarts}` : ''}`,
        // General was started over while on screen: what it owed on opening is not owed again.
        restarted: restarts > 0,
        initialSessionId: general ? generalId : sessionId,
        onSessionCreated: general ? onGeneralCreated : onThreadCreated,
        threadFeed: general ? generalThreads : undefined,
        waitingThreads: waitingThreadCount(generalThreads.threads),
        openThread,
        backToGeneral,
        resumeOffer,
        header,
        threadActions: threadId
            ? {
                  onRenameSession: () => rename(threadId, conversation?.title ?? null),
                  onArchiveSession: () => threadArchive.archive(threadId),
                  onDeleteSession: () => threadArchive.remove(threadId),
              }
            : undefined,
        // Only once General has a row, and never while it answers: that would cut the answer.
        onResetGeneral: general && generalId && conversation?.status !== 'working' ? () => threadArchive.reset(generalId, sharedGeneral) : undefined,
    }
}
