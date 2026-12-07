import { FOREMAN_AGENT_ID, FOREMAN_DISPLAY_NAME, FOREMAN_KICKOFF_MARKER, hubPath, mobilePages, type ForemanSurface } from '@rerun/contracts'
import { router } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { fetchForemanEngineFiles, fetchForemanState } from '@/api/foreman'
import { markInboxRead } from '@/api/inbox'
import { useAuth } from '@/auth/AuthProvider'
import { takePendingAsk } from '@/chat/pending-ask'
import { foremanEndpoints } from '@/chat/endpoints'
import { useChatBack } from '@/components/layout/useChatBack'
import { ForemanOrb } from '@/components/orb/ForemanOrb'
import { AppText } from '@/components/ui/AppText'
import { PillButton } from '@/components/ui/PillButton'
import { environment, webHost } from '@/config/environment'
import { cachedForeman } from '@/data/local-cache'
import { useAgentModels } from '@/data/useAgentModels'
import { foremanLabel, rememberForemanName, useForemanName } from '@/data/useForemanName'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

import { CHAT_HEADER_HEIGHT, ChatHeader } from './ChatHeader'
import { CONTROL } from './ComposerControls'
import { GENERAL_PAGE_ID, generalPaneKey } from './conversation-pages'
import { stateOf } from './conversation-sections'
import { BLUR_ABOVE_FOOTER, ConversationPane, type ChatCoworker } from './ConversationPane'
import { ConversationSkeleton } from './ConversationSkeleton'
import { ResumeChatPill } from './ResumeChatPill'
import { waitingThreadCount } from './threads/general-threads'
import { opensGeneral, useThreadNavigation } from './threads/thread-navigation'
import { useGeneralThreads } from './threads/useGeneralThreads'
import { useConversationArchive } from './useConversationArchive'
import { useConversationRename } from './useConversationRename'
import { useForemanConversations } from './useCoworkerConversations'
import { useOpenChats } from './useOpenChats'

const FOREMAN: Omit<ChatCoworker, 'role'> = { id: FOREMAN_AGENT_ID, kind: 'foreman', name: FOREMAN_DISPLAY_NAME, status: 'idle' }

type SurfaceState = ForemanSurface | 'loading' | 'error'


// Where the pane's transcript rests above its composer, so the conversation that replaces this
// skeleton lands where it already stood.
const COMPOSER_AREA = CONTROL + spacing.sm * 3 + BLUR_ABOVE_FOOTER

function LoadingConversation() {
    const insets = useSafeAreaInsets()
    return (
        <View style={{ flex: 1, justifyContent: 'flex-end', paddingHorizontal: spacing.xl - 4, paddingTop: insets.top + CHAT_HEADER_HEIGHT + spacing.lg, paddingBottom: insets.bottom + COMPOSER_AREA }}>
            <ConversationSkeleton />
        </View>
    )
}

function Notice({ title, body, onRetry }: { title: string; body: string; onRetry?: () => void }) {
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileChat.foreman')
    return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingHorizontal: spacing.xl, paddingTop: insets.top + CHAT_HEADER_HEIGHT, paddingBottom: insets.bottom + spacing.xxl }}>
            <ForemanOrb size={64} />
            <View style={{ alignItems: 'center', gap: spacing.xs }}>
                <AppText variant="title" style={{ textAlign: 'center' }}>
                    {title}
                </AppText>
                <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                    {body}
                </AppText>
            </View>
            {onRetry && <PillButton label={t('retry')} variant="secondary" onPress={onRetry} />}
        </View>
    )
}

// The Foreman of the workspace, the one running on its machine, like a coworker: its General with the
// threads it opened, or one of those threads pushed on top of it. The onboarding's lives on the web: a
// workspace still in it is sent there. `sessionId` is null for a new thread, or `last` / `general` for
// General. What the search asks lands in General.
export function ForemanChat({ sessionId }: { sessionId: string | null }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.foreman')
    const name = useForemanName()
    const foreman = useMemo<ChatCoworker>(() => ({ ...FOREMAN, name: foremanLabel(name), role: t('role') }), [t, name])
    const chatBack = useChatBack()
    const { session, me } = useAuth()
    const [openedAsGeneral] = useState(() => opensGeneral(sessionId, null))
    const [ask] = useState(() => (openedAsGeneral ? takePendingAsk() : undefined))
    // Where the last visit found the Foreman: the page opens on it.
    const [kept] = useState(() => (me ? cachedForeman(me.workspace.id).read() : null))
    const [surface, setSurface] = useState<SurfaceState>(kept?.surface ?? 'loading')
    const [greetOwed, setGreetOwed] = useState(false)
    const [attempt, setAttempt] = useState(0)
    const { conversations: listed, loaded: conversationsLoaded, reload: loadConversations } = useForemanConversations()
    const { titled, rename } = useConversationRename(loadConversations)
    const conversations = useMemo(() => listed.map(titled), [listed, titled])
    const [filesOnEngine, setFilesOnEngine] = useState(false)
    // Read by the pane's endpoints at upload time, long after the render that built them.
    const filesOnEngineRef = useRef(false)
    const generalId = conversations.find(conversation => conversation.kind === 'general')?.id ?? null
    const general = openedAsGeneral || (sessionId !== null && sessionId === generalId)
    const [bornId, setBornId] = useState<string | null>(null)
    const conversationId = general ? generalId : (sessionId ?? bornId)
    const conversation = conversationId ? conversations.find(item => item.id === conversationId) : undefined
    const { resume, select: pickChat, dismiss: dismissResume, settle: settleResume } = useOpenChats(FOREMAN_AGENT_ID, { openedOn: general ? null : conversationId, activeId: general ? null : (conversationId ?? undefined) })
    const threadsCaller = session && me ? { accessToken: session.access_token, workspaceId: me.workspace.id } : null
    const generalThreads = useGeneralThreads(threadsCaller, FOREMAN_AGENT_ID, conversations)
    const { openThread, backToGeneral } = useThreadNavigation(FOREMAN_AGENT_ID, generalId)
    const { models } = useAgentModels(surface === 'engine' ? FOREMAN_AGENT_ID : null)
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const signedIn = Boolean(accessToken)

    // A refreshed token is not a new request: following it would remount the conversation and lose
    // its draft.
    const latestToken = useRef(accessToken)
    useEffect(() => {
        latestToken.current = accessToken
    }, [accessToken])

    // On screen is read, as on a coworker's page: only an Unread one, the inbox's read also sends a
    // waiting conversation back to idle.
    const unseen = !!conversation && stateOf(conversation) === 'new'
    useEffect(() => {
        const token = latestToken.current
        if (!unseen || !conversationId || !token || !workspaceId) return
        markInboxRead({ accessToken: token, workspaceId }, [conversationId])
            .then(loadConversations)
            .catch(() => {})
    }, [unseen, conversationId, workspaceId, loadConversations])

    useEffect(() => {
        const token = latestToken.current
        if (!signedIn || !token || !workspaceId) return
        let cancelled = false
        fetchForemanState({ accessToken: token, workspaceId })
            .then(state => {
                if (cancelled) return
                rememberForemanName(workspaceId, state.name ?? null, state.surface)
                setSurface(state.surface)
                setGreetOwed(state.greet === true)
            })
            // Offline, the page stays on what the phone knew.
            .catch(() => {
                if (!cancelled) setSurface(current => (kept && current !== 'loading' ? current : 'error'))
            })
        return () => {
            cancelled = true
        }
    }, [signedIn, workspaceId, attempt, kept])

    useEffect(() => {
        const token = latestToken.current
        if (surface !== 'engine' || !token || !workspaceId) return
        let cancelled = false
        fetchForemanEngineFiles({ accessToken: token, workspaceId })
            .then(supported => {
                if (cancelled) return
                filesOnEngineRef.current = supported
                setFilesOnEngine(supported)
            })
            .catch(() => {})
        return () => {
            cancelled = true
        }
    }, [surface, workspaceId])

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

    // The first words the onboarding left owed, asked for once General is known to be empty.
    const greeting = greetOwed && conversationsLoaded && !generalId ? FOREMAN_KICKOFF_MARKER : undefined
    const engine = surface === 'engine'
    const threadId = general ? null : conversationId
    // What the search asked is sent by the pane it opened: mounted again on a General the list names
    // meanwhile, it would ask twice. That send lands in the same General, read once it ends.
    const paneKey = !openedAsGeneral ? 'thread' : ask ? GENERAL_PAGE_ID : generalPaneKey(generalId, bornGeneralId)

    return (
        <View style={{ flex: 1, backgroundColor: theme.background }}>
            {surface === 'loading' && <LoadingConversation />}
            {engine && (general && !generalId && !conversationsLoaded ? (
                <LoadingConversation />
            ) : (
                <ConversationPane
                    key={paneKey}
                    coworker={foreman}
                    makeEndpoints={() => foremanEndpoints(() => filesOnEngineRef.current, { general })}
                    initialSessionId={general ? generalId : sessionId}
                    onSessionCreated={general ? onGeneralCreated : onThreadCreated}
                    models={models}
                    status={conversation?.status ?? null}
                    limitResumesAt={conversation?.limitResumesAt ?? null}
                    onStatusChange={loadConversations}
                    webUrl={`${environment.apiUrl}${hubPath(mobilePages.webApp, {})}`}
                    initialMessage={general ? (ask ?? greeting) : undefined}
                    canAttach={filesOnEngine}
                    threadFeed={general ? generalThreads : undefined}
                    onOpenThread={openThread}
                    aboveComposer={general && resume ? <ResumeChatPill resume={resume} onContinue={continueResume} onDismiss={dismissResume} /> : undefined}
                />
            ))}
            {(surface === 'onboarding' || surface === 'none') && <Notice title={t(`away.${surface}.title`)} body={t(`away.${surface}.body`, { host: webHost })} />}
            {surface === 'error' && (
                <Notice
                    title={t('unreachableTitle')}
                    body={t('unreachableBody')}
                    onRetry={() => {
                        setSurface('loading')
                        setAttempt(current => current + 1)
                    }}
                />
            )}
            <ChatHeader
                coworker={foreman}
                conversation={general ? { kind: 'general' } : { kind: 'thread', title: conversation?.title ?? null, loading: !!sessionId && !conversation && !conversationsLoaded }}
                running={conversation?.status === 'working'}
                onBack={general ? chatBack : backToGeneral}
                onOpenDetails={engine ? () => router.push({ pathname: '/coworker/[id]', params: { id: FOREMAN_AGENT_ID, name: foreman.name } }) : undefined}
                threads={general && engine ? { waiting: waitingThreadCount(generalThreads.threads), onOpen: () => router.push({ pathname: '/threads', params: { name: foreman.name } }) } : undefined}
                onRenameSession={threadId && engine ? () => rename(threadId, conversation?.title ?? null) : undefined}
                onArchiveSession={threadId && engine ? () => threadArchive.archive(threadId) : undefined}
                onDeleteSession={threadId && engine ? () => threadArchive.remove(threadId) : undefined}
            />
        </View>
    )
}
