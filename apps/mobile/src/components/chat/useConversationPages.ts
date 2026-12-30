import { reportBestEffortFailure, type ResumeChat } from '@rerun/contracts'
import { router } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import { markConversationUnread } from '@/api/chat'
import { markInboxRead } from '@/api/inbox'
import { useAuth } from '@/auth/AuthProvider'
import { useReloadOnReturn } from '@/lib/reload-on-return'

import type { HeaderConversation } from './ChatHeader'
import { GENERAL_PAGE_ID, generalPaneKey, pageOf } from './conversation-pages'
import { stateOf } from './conversation-sections'
import type { ConversationActions } from './threads/ConversationLongPress'
import { panelThreads } from './threads/conversation-panel'
import type { MarkAllReadProps } from './threads/MarkAllRead'
import { waitingThreads } from './threads/general-threads'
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
}

/**
 * The pages of a chat, the same for a coworker and for the Chief of Staff: its General, with its
 * threads hanging between the messages, or one of those threads pushed on top of it. Which one the
 * route opens, the pane it mounts and what its first send names, the conversation picked on another
 * device, the header's thread actions, and the read of an unread conversation once it is on screen.
 */
export function useConversationPages(list: LiveConversations, { agentId, sessionId, knownGeneralId = null, holdGeneralPane = false }: PagesOptions) {
    const t = useTranslations('mobileChat.header')
    const tCommon = useTranslations('mobileCommon')
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const caller = accessToken && workspaceId !== undefined ? { accessToken, workspaceId } : null
    const { loaded, reload } = list
    // The conversation opened on top of this one was read or marked unread there, which moves no row this list follows.
    useReloadOnReturn(reload)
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
    const { forget, settle, setUnseen } = generalThreads
    // What the Conversations panel lists: General's threads, and the old ones used again the pages stop before.
    const panelFeed = useMemo(() => ({ ...generalThreads, threads: panelThreads(conversations, generalThreads.threads) }), [generalThreads, conversations])
    const threadGone = useCallback(
        (id: string) => {
            forget(id)
            if (id === conversationId) backToGeneral()
        },
        [forget, backToGeneral, conversationId]
    )
    const threadArchive = useConversationArchive({ onGone: threadGone, reload })

    // A refreshed token is not a new conversation on screen: it is not read again for it.
    const latestToken = useRef(accessToken)
    useEffect(() => {
        latestToken.current = accessToken
    }, [accessToken])

    // On screen is read: a finished run leaves Unread once it is opened. Only an Unread one: the
    // inbox's read also sends a waiting conversation back to idle.
    // Marked unread while it is on screen, it stays so until it is opened again.
    const [marked, setMarked] = useState<{ onScreen: string | null; id: string | null }>({ onScreen: conversationId, id: null })
    if (marked.onScreen !== conversationId) setMarked({ onScreen: conversationId, id: null })
    const unseen = !!conversation && stateOf(conversation) === 'new' && marked.id !== conversationId
    useEffect(() => {
        const token = latestToken.current
        if (!unseen || !conversationId || !token || !workspaceId) return
        markInboxRead({ accessToken: token, workspaceId }, [conversationId])
            .then(() => {
                setUnseen(conversationId, false)
                return reload()
            })
            .catch(err => reportBestEffortFailure(err, 'conversation not marked read', { conversationId }))
    }, [unseen, conversationId, workspaceId, reload, setUnseen])

    const markUnread = async (id: string) => {
        const token = latestToken.current
        if (!token || !workspaceId) return
        if (id === conversationId) setMarked({ onScreen: conversationId, id })
        try {
            await markConversationUnread({ accessToken: token, workspaceId }, id)
            setUnseen(id, true)
            await reload()
        } catch (err) {
            setMarked(current => (current.id === id ? { ...current, id: null } : current))
            Alert.alert(t('markUnreadFailed'), err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'))
        }
    }

    // Everything that waits on the person, automatic conversations included, set aside at once: the hub
    // sends them back to idle (an approval addressed to another member stays). The badge and the panel's
    // line leave at once and stay gone until the list is read again; the older pages of threads, which
    // the hub does not read again, are set to idle where they are.
    const [handled, setHandled] = useState<ReadonlySet<string> | null>(null)
    const waiting = waitingThreads(panelFeed.threads).filter(thread => !handled?.has(thread.id))
    const markAllRead: MarkAllReadProps = {
        count: waiting.length,
        onConfirm: async () => {
            const token = latestToken.current
            const ids = new Set(waiting.map(thread => thread.id))
            if (!token || !workspaceId || ids.size === 0) return
            setHandled(ids)
            try {
                await markInboxRead({ accessToken: token, workspaceId }, [...ids])
                settle(ids)
                await reload()
            } finally {
                setHandled(null)
            }
        },
    }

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
        // Every thread of the coworker, read a page at a time: what the Conversations panel lists. `listed`:
        // the list followed live, for the panel to read the runs of one routine over it.
        threads: panelFeed,
        listed: { conversations, complete: list.complete },
        waitingThreads: waiting.length,
        markAllRead,
        openThread,
        backToGeneral,
        resumeOffer,
        header,
        conversationActions: {
            onRename: (id: string, title: string) => rename(id, title),
            onMarkUnread: (id: string) => void markUnread(id),
            onArchive: threadArchive.archive,
            onDelete: threadArchive.remove,
        } satisfies ConversationActions,
    }
}
