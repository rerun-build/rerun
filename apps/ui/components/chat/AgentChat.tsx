'use client'

import { ModelSelector } from '@/components/agent/ModelSelector'
import { ResetGeneralAction, type GeneralReset } from '@/components/agent/sheet/ResetGeneralDialog'
import { Context } from '@/components/ai-elements/context'
import { CHAT_THREAD_COLUMN, Conversation, ConversationContent, type ConversationHandle, ConversationScrollButton } from '@/components/ai-elements/conversation'
import { Message, MessageContent } from '@/components/ai-elements/message'
import { AgentChatFooter } from '@/components/chat/agent-chat/AgentChatFooter'
import { CoworkerEmptyState } from '@/components/chat/agent-chat/CoworkerEmptyState'
import { RoutineOfferDock } from '@/components/chat/RoutineOfferDock'
import { AgentChatPendingHitl } from '@/components/chat/agent-chat/AgentChatPendingHitl'
import { useAlertAcknowledge } from '@/components/chat/agent-chat/useAlertAcknowledge'
import { useChatModelControls } from '@/components/chat/agent-chat/useChatModelControls'
import { MeetingCard } from '@/components/chat/meeting/MeetingCard'
import { latestStartedMeeting } from '@/components/chat/meeting/meeting-dock'
import { VoiceDraftList } from '@/components/chat/voice-draft/VoiceDraftList'
import { useCoworkerConversation, type AgentChatSessionInsert } from '@/components/chat/agent-chat/useCoworkerConversation'
import { useCoworkerHistory } from '@/components/chat/agent-chat/useCoworkerHistory'
import { useCoworkerQueue } from '@/components/chat/agent-chat/useCoworkerQueue'
import { useReplayedRunError } from '@/components/chat/agent-chat/useReplayedRunError'
import { useResumeAfterUpgrade } from '@/components/chat/agent-chat/useResumeAfterUpgrade'
import { useRunTracking } from '@/components/chat/agent-chat/useRunTracking'
import { useSentSinceIdle } from '@/components/chat/agent-chat/useSentSinceIdle'
import { LiveCall } from '@/components/voice/LiveCall'
import { ChatActivityLoader } from '@/components/chat/ChatActivityLoader'
import { ChatComposer, type ChatComposerHandle } from '@/components/chat/ChatComposer'
import { useMachineComposerGate } from '@/components/machine/useMachineComposerGate'
import { ChatScreen, useChatScreenSlot } from '@/components/chat/ChatScreen'
import { ChatTranscript } from '@/components/chat/ChatTranscript'
import { useLiveTaskRun } from '@/components/teach/LiveTaskRun'
import { ComposerSubscriptionCta } from '@/components/chat/ComposerSubscriptionCta'
import { ConversationErrorNotice } from '@/components/chat/ConversationErrorNotice'
import { FeatureRequestConversationProvider } from '@/components/chat/feature-request/FeatureRequestConversation'
import { InstallGate } from '@/components/chat/InstallGate'
import { mentionMenuBox, useMentionAutocomplete, type MentionAgent, type MentionMenuBox, type MentionPeople, type MentionSlashCommand } from '@/components/chat/MentionAutocomplete'
import { useMessageActions } from '@/components/chat/message-actions/useMessageActions'
import { MessageFeedbackDialog } from '@/components/chat/MessageFeedbackDialog'
import { OlderMessagesEdge } from '@/components/chat/OlderMessagesEdge'
import { QuoteSelectionPill, useQuoteSelection } from '@/components/chat/quote/QuoteSelectionPill'
import { QuoteReplyContext, useQuoteReply, type QuoteSide } from '@/components/chat/quote/useQuoteReply'
import { useMentionComputers } from '@/components/computers/useMentionComputers'
import { SkeletonChat } from '@/components/ui/skeleton'
import { BudgetExhaustedNotice } from '@rerun/cloud/billing.client'
import type { QuestionFormHandle } from '@rerun/ui/chat'
import type { CatalogEntry } from '@rerun/ui/new-agent'

import { updateAgentConfigAction } from '@/app/api/_actions/agent.actions'
import { restoreConversationAction } from '@/app/api/_actions/session.actions'
import type { ThreadFeed } from '@/hooks/useAgentThreads'
import { draftConversationId, readAgentModel, useAgentModel } from '@/hooks/useAgentModel'
import { invalidateAgentSkillSummaries } from '@/hooks/useAgentSkillSummaries'
import { useArriveByTop } from '@/hooks/useArriveByTop'
import { useConnectorServices } from '@/hooks/useConnectorServices'
import { useMemberProfiles } from '@/hooks/useMemberProfiles'
import { useMessageFeedback } from '@/hooks/useMessageFeedback'
import { useQueuedMessage } from '@/hooks/useQueuedMessage'
import { useSessionLimitPause } from '@/hooks/useSessionLimitPause'
import { useShowTaskCommand } from '@/hooks/useShowTaskCommand'
import { useSideQuestion, useSideQuestionCommands } from '@/hooks/useSideQuestion'
import { useSkillProposals } from '@/hooks/useSkillProposals'
import { useVoiceDrafts } from '@/hooks/useVoiceDrafts'
import { stepGroupShowsActivity } from '@/lib/agent-chat-loader'
import { classifyChatError, installInFlightOf, resumesByItself, unwrapChatError } from '@/lib/chat-error'
import { findPendingHitl, pendingMcpSignIn, pendingTakeover, serializeSpendDecision, HITL_CANCELLED, type SpendDecision } from '@/lib/chat-hitl'
import { summarizePendingHitl } from '@/lib/chat/hitl-cue'
import { buildInstallMessage } from '@/lib/chat/install-marker'
import { authorIdOf, authorShortName, authorTurnsOf, FORMER_MEMBER } from '@/lib/chat/message-author'
import { turnRanOutOfPaidCredit } from '@/lib/chat/paid-data-credit'
import { useMentionsStore } from '@/stores/mentions.store'
import { useUnseenRunsStore } from '@/stores/unseen-runs.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { useApproverComposerGate } from '@/hooks/useApprovalApprover'
import { useThreadActivities } from '@/hooks/useThreadActivities'
import { cn } from '@/lib/utils'
import { track } from '@rerun/analytics/client'
import { isClaudePlanOffered } from '@rerun/cloud/billing'
import { contextPercentOf, contextWindowOf, ORGANIZATION_AUTHOR_ID, QUOTE_FROM_USER, screenSite } from '@rerun/contracts'
import { scrollFadeMask, useScrollEdges } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { toast } from 'sonner'

const SCROLL_FADE = 32

type AgentChatProps = {
    uid: string
    active: boolean
    // Active, and its coworker's panel open on it. `active` when absent.
    onScreen?: boolean
    agentId: string
    agentName: string
    sessionId: string | null
    // The conversation to show is still being looked up (General's): its history is on its way, not empty.
    sessionPending?: boolean
    onSessionCreated: (id: string, title?: string) => void
    initialRunId?: string | null
    // Bumped each time the conversation is opened from somewhere else (a notification, the inbox):
    // it then lands on its latest message, or on the top of the question it is waiting on.
    arrival?: number
    // A link to one message opened the conversation: it is selected and brought into view.
    focusMessageId?: string
    mentionAgents?: MentionAgent[]
    // `null` while the agent's skills are not read yet.
    mentionSkills?: { slug: string; name: string; description?: string }[] | null
    // The teammates `@` offers under the coworkers; none in a conversation nobody else is in.
    mentionPeople?: MentionPeople | null
    sessionWorking?: boolean
    sessionIdle?: boolean
    alertPending?: boolean
    onAlertSeen?: () => void
    body?: Record<string, unknown>
    // The first line of the thread, above its first message: who opened the conversation.
    opening?: ReactNode
    suppressEmptyState?: boolean
    setup?: { pending: boolean; prompt: string; skipped: boolean; sessionId: string | null }
    onSetupSkipped?: () => void
    // Opens the conversation the agent's install already runs in.
    onOpenInstall?: (sessionId: string) => void
    onRunFinished?: () => void
    onSessionInserted?: (session: AgentChatSessionInsert) => void
    onSessionStatusChange?: (sessionId: string, status: 'working' | 'idle' | 'error') => void
    onMessageSent?: () => void
    // Opens a blank conversation with this coworker, the way out of one it cannot reach.
    onNewConversation?: () => void
    // General only: the coworker's threads, each hung under the message it was opened after.
    threadFeed?: ThreadFeed
    // General once it has a row: its context gauge offers to start it over.
    generalReset?: GeneralReset
    onOpenThread?: (sessionId: string, title: string) => void
    composerPlaceholder?: string
    // Floats between the transcript and the composer.
    aboveComposer?: ReactNode
    // A voice call placed in this conversation: its bar stands where the composer was until it ends.
    call?: { id: string; onEnd: () => void; onReveal: () => void } | null
}

const NO_COMMANDS: MentionSlashCommand[] = []

export function AgentChat({ uid, active, onScreen = active, agentId, agentName, sessionId, sessionPending = false, onSessionCreated, initialRunId, arrival = 0, focusMessageId, mentionAgents = [], mentionSkills = [], mentionPeople = null, sessionWorking = false, sessionIdle = false, alertPending = false, onAlertSeen, body, opening, suppressEmptyState = false, setup, onSetupSkipped, onOpenInstall, onRunFinished, onSessionInserted, onSessionStatusChange, onMessageSent, onNewConversation, threadFeed, generalReset, onOpenThread, composerPlaceholder, aboveComposer, call = null }: AgentChatProps) {
    const t = useTranslations('chat.agentChat')
    const tHitlCue = useTranslations('chat.hitlCue')
    const { workspace, user, organizationStaff } = useSession()
    const authorId = organizationStaff ? ORGANIZATION_AUTHOR_ID : user?.id

    const sessionIdRef = useRef(sessionId)
    sessionIdRef.current = sessionId

    const onMessageSentRef = useRef(onMessageSent)
    onMessageSentRef.current = onMessageSent

    const queueState = useQueuedMessage(uid)

    // The composer owns its own text, draft and attachments (see ChatComposer). What is left here
    // is the handle, for the two paths that hand a message back to it.
    const composerRef = useRef<ChatComposerHandle | null>(null)

    // A pending ask_user replaces the composer, and its free answer takes the mentions over.
    const questionFormRef = useRef<QuestionFormHandle | null>(null)

    // Picking a mention writes `el.value` directly, which fires no React change event, so the
    // hook hands the new text back to whichever of the two is mounted to keep its value in sync.
    const syncMentionTarget = useCallback((text: string) => {
        composerRef.current?.sync(text)
        questionFormRef.current?.sync(text)
    }, [])
    const mentionComputers = useMentionComputers()
    const side = useSideQuestion({ kind: 'coworker', agentId, sessionId, pick: () => readAgentModel(agentId, sessionIdRef.current ?? draftConversationId(uid)) }, agentName)
    const sideQuestionCommands = useSideQuestionCommands(side)
    const showTaskCommands = useShowTaskCommand({ agentId, name: agentName, sessionId, active })
    const composerCommands = useMemo(() => [...showTaskCommands, ...sideQuestionCommands], [showTaskCommands, sideQuestionCommands])
    // The commands only where the composer holds the field: a pending question's answer shares it, with no
    // strip nor card to show for it. Set below, once the pending question is known.
    const [sideOffered, setSideOffered] = useState(true)
    const { inputRef, menu: mentionMenu, tokens: mentionTokens, commands: mentionCommands, textareaProps: mentionTextareaProps } = useMentionAutocomplete(mentionAgents, mentionSkills, syncMentionTarget, mentionComputers.computers, mentionComputers.refresh, undefined, sideOffered ? composerCommands : NO_COMMANDS, mentionPeople)

    // The field is the composer in the footer or a pending question's answer in the thread, so the
    // menu is placed against the whole chat and sits on the field wherever it is.
    const chatRootRef = useRef<HTMLDivElement>(null)
    const [mentionMenuPlace, setMentionMenuPlace] = useState<MentionMenuBox | null>(null)
    const mentionMenuOpen = mentionMenu !== null
    useLayoutEffect(() => {
        const root = chatRootRef.current
        const input = inputRef.current
        if (!mentionMenuOpen || !root || !input) return
        setMentionMenuPlace(mentionMenuBox(input, root))
    }, [mentionMenuOpen, inputRef])

    // An attachment in flight holds the queued message back until its last byte.
    const [uploading, setUploading] = useState(false)

    const uploadTarget = useMemo(() => ({ kind: 'agent', agentId }) as const, [agentId])

    // Per-conversation model override (see useAgentModel).
    const conversationId = sessionId ?? draftConversationId(uid)
    const { selection: modelSelection, select: selectModel } = useAgentModel(agentId, conversationId)

    // A long conversation holds its last turns, the older ones read as the person scrolls up.
    const conversationRef = useRef<ConversationHandle | null>(null)
    const scrollRef = useMemo<RefObject<HTMLElement | null>>(() => ({ get current() { return conversationRef.current?.scrollRef.current ?? null } }), [])

    const takeBackVoiceRef = useRef((_text: string): boolean => false)
    const conversation = useCoworkerConversation({ uid, active, agentId, sessionId, sessionIdRef, authorId, model: modelSelection, body, focusMessageId, threadFeed, conversationRef, composerRef, queue: { length: queueState.queue.length, accepted: queueState.accepted, stayed: queueState.stayed, rebind: queueState.rebind, enqueue: queueState.enqueue }, takeBackVoiceRef, onSessionCreated, onSessionInserted, onSessionStatusChange, onRunFinished })
    const { messages, setMessages, status, error, clearError, messagesRef, readHistoryOrNothing, applyHistory, reconnecting, runError, setRunError, contextStats, conversationTokens, send: sendMessage, regenerate: replayTurn, retryLastTurn, forgetLastSent, stopping, stopCoworkerRun: stopRun, activeRunIdRef, generalWindow, askNotificationPermission } = conversation

    const contextPercent = contextPercentOf(contextStats)
    const reportGeneralContext = generalReset?.reportContext
    useEffect(() => reportGeneralContext?.(contextPercent), [reportGeneralContext, contextPercent])

    const [scroller, setScroller] = useState<HTMLElement | null>(null)
    const [chatRoot, setChatRoot] = useState<HTMLElement | null>(null)
    useEffect(() => {
        setScroller(conversationRef.current?.scrollRef.current ?? null)
        setChatRoot(chatRootRef.current)
    }, [])
    const scrollEdges = useScrollEdges(scroller, { fadeSize: SCROLL_FADE })
    const scrollMask = scrollFadeMask(scrollEdges)

    // What the user already typed stays, after the reply: they may have pasted the value first.
    const draftReply = useCallback(
        (text: string) => {
            const el = inputRef.current
            if (!composerRef.current?.restore(text) && el && !el.value.startsWith(text)) {
                el.value = `${text}${el.value.trimStart()}`
                el.setSelectionRange(el.value.length, el.value.length)
                composerRef.current?.sync(el.value)
            }
            composerRef.current?.focus()
        },
        [inputRef]
    )

    // Only on a conversation nobody has spoken in yet: once the install is under way, the user
    // answers the agent's questions like in any other chat, and a fresh tab offers the button again.
    const showInstallGate = !!setup?.pending && !setup.skipped && messages.length === 0
    const connectors = useConnectorServices(agentId)
    const installApps = useMemo(() => {
        const bySlug = new Map<string, CatalogEntry>()
        for (const service of connectors.map.values()) {
            if (!service.custom && !bySlug.has(service.slug)) bySlug.set(service.slug, { slug: service.slug, name: service.name, icon: service.icon, category: service.category })
        }
        return [...bySlug.values()]
    }, [connectors.map])

    // A request the turn stopped on (ask_user, request_approval…) ends the turn; the answer comes
    // back as a plain message of the user. Closing a block ends the conversation without answering
    // it. A live call never reads `idle` (it goes `working` then `awaiting_*`), so an idle session is
    // one whose block was closed, and it stays closed across a reload. Except an idle read before a
    // turn this tab sent: it cannot have closed that turn's card (RER-1598, see useSentSinceIdle).
    const [dismissedHitlCallId, setDismissedHitlCallId] = useState<string | null>(null)

    const sentSinceIdle = useSentSinceIdle(sessionIdle, status)

    const pendingHitl = useMemo(() => {
        if (status === 'streaming' || status === 'submitted') return null
        if (sessionIdle && !sentSinceIdle) return null
        return findPendingHitl(messages, dismissedHitlCallId)
    }, [messages, status, sessionIdle, sentSinceIdle, dismissedHitlCallId])

    // A tab kept mounted keeps the place it was read at, which may be far up the thread: being
    // sent here re-arms the follow. Once per arrival, so coming back to it by its tab later does not.
    const arrivedRef = useRef(0)
    useEffect(() => {
        if (!active || arrival === arrivedRef.current) return
        arrivedRef.current = arrival
        conversationRef.current?.scrollToBottom('instant')
    }, [active, arrival])
    const pendingHitlRef = useArriveByTop(conversationRef, pendingHitl ? `${pendingHitl.toolCallId}:${arrival}` : null)
    const pendingCue = useMemo(() => (pendingHitl ? { key: pendingHitl.toolCallId, summary: summarizePendingHitl(pendingHitl.kind, pendingHitl.input, tHitlCue), blockRef: pendingHitlRef } : null), [pendingHitl, pendingHitlRef, tHitlCue])

    // Raised by the agent mid-turn, decided here without a message and without a run: accepting
    // starts the writing on the engine and this row reports it when it lands.
    const skillProposals = useSkillProposals(agentId, sessionId ?? null, status)

    // An accepted proposal is written in the background and lands after the turn that raised it,
    // so the `/` menu learns about the new skill here rather than from the end of a run.
    const undecidedProposalIdsRef = useRef<ReadonlySet<string>>(new Set())
    useEffect(() => {
        const undecided = new Set<string>()
        let landed = false
        for (const proposal of skillProposals.proposals.values()) {
            if (proposal.status === 'proposed' || proposal.status === 'accepted') undecided.add(proposal.id)
            else if (proposal.status === 'applied' && undecidedProposalIdsRef.current.has(proposal.id)) landed = true
        }
        undecidedProposalIdsRef.current = undecided
        if (landed) invalidateAgentSkillSummaries(agentId)
    }, [skillProposals.proposals, agentId])

    // Opening a conversation reads its results, and a run finishing while it is on screen is read too.
    useEffect(() => {
        if (!onScreen || !sessionId) return
        return useUnseenRunsStore.getState().view(sessionId)
    }, [onScreen, sessionId])

    // And it reads what a teammate mentioned you for in it, including one landing while it is open.
    const mentionedHere = useMentionsStore(s => !!sessionId && s.mentions.some(mention => mention.conversationId === sessionId))
    useEffect(() => {
        if (active && sessionId && mentionedHere) useMentionsStore.getState().readConversation(sessionId)
    }, [active, sessionId, mentionedHere])

    const { budgetNotice, creditHasRoom, replayedRunErrorRef, showReplayedRunError } = useReplayedRunError({ status, setRunError })

    const { historyAwaited, lastKnown, shown, attachRunId, snapshotRun, routineRuns } = useCoworkerHistory({ active, agentId, sessionId, sessionPending, sessionWorking, initialRunId, sessionIdRef, activeRunIdRef, conversation, proposals: skillProposals, showReplayedRunError })

    // Whether the conversation is busy at all, this tab's own stream included. It decides the
    // loader, whether a message goes out or waits in the queue, and what the send button offers.
    const showLoader = status === 'submitted' || status === 'streaming' || sessionWorking || reconnecting
    const alert = useAlertAcknowledge({ sessionId, alertPending, messages, settled: !historyAwaited && !showLoader, onAlertSeen, onSessionStatusChange })

    useRunTracking({ agentId, status, runError, replayedRunErrorRef })

    // A run the engine did not confirm stopped is followed again: the person is told it goes on.
    const handleStop = useCallback(() => {
        void stopRun().then(stopped => {
            if (!stopped) toast.error(t('stopRunFailed'))
        })
    }, [stopRun, t])

    // "Always allow" is written before the reply goes out, so the run the reply starts already reads
    // it. A failed write leaves the approval itself standing, scoped to its estimate, and the reply
    // drops the flag: the coworker would otherwise read that paid data no longer asks while the
    // engine still holds it to this estimate.
    const submitSpend = useCallback(
        async (decision: SpendDecision, answering: string) => {
            let granted = decision
            if (decision.always && agentId) {
                const result = await updateAgentConfigAction(agentId, { paidDataAlwaysAllow: true })
                if (!result.success) {
                    toast.error(t('alwaysAllowFailed'))
                    granted = { purpose: decision.purpose, decision: 'approved' }
                }
            }
            sendMessage({ text: serializeSpendDecision(granted) }, { body: { answering } })
        },
        [agentId, sendMessage, t]
    )

    const dismissHitl = useCallback(
        (toolCallId: string) => {
            setDismissedHitlCallId(toolCallId)
            handleStop()
        },
        [handleStop]
    )

    // The install this tab just asked for already runs in another conversation, started from a tab
    // or a device this one had not heard of yet. Nothing was sent: the tab goes back to blank and
    // the user lands in the install under way.
    useEffect(() => {
        if (!error) return
        const inFlight = installInFlightOf(error.message)
        if (!inFlight) return
        forgetLastSent()
        setMessages([])
        clearError()
        onOpenInstall?.(inFlight.sessionId)
    }, [error, forgetLastSent, setMessages, clearError, onOpenInstall])

    const clearFailure = useCallback(() => {
        setRunError(null)
        clearError()
    }, [setRunError, clearError])
    const models = useChatModelControls({ pickerKey: uid, agentId, sessionId, selectModel, clearFailure })
    const machineGate = useMachineComposerGate()
    const composer = useApproverComposerGate(pendingHitl, agentId, machineGate && !machineGate.ready ? machineGate : { ready: models.modelReady, onBlocked: models.blockSend, hint: models.modelHint ?? machineGate?.hint })
    const { features } = models

    // Read through a ref: the transcript is memoised, and the board passes a new arrow on each render.
    const onOpenThreadRef = useRef(onOpenThread)
    useEffect(() => {
        onOpenThreadRef.current = onOpenThread
    })
    const openThread = useCallback((threadId: string, title: string) => onOpenThreadRef.current?.(threadId, title), [])
    const stopFollowing = useCallback(() => conversationRef.current?.stopScroll(), [])
    const focusComposer = useCallback(() => composerRef.current?.focus(), [])
    const threadActivities = useThreadActivities(agentId, threadFeed?.threads, onScreen)
    const messageActions = useMessageActions({ active, agentId, agentName, sessionId, messages, setMessages, readHistory: readHistoryOrNothing, applyHistory, replay: replayTurn, busy: status === 'submitted' || status === 'streaming', onScreen, rootRef: chatRootRef, stopFollowing, inputRef, focusMessageId, arrival, error, clearError, onOpenThread: openThread, memberId: authorId ?? null })
    // Inline, this arrow would be a new prop on every render and would defeat the transcript's memo.
    const { regenerateReply: handleRegenerate, onComposerKeyDown } = messageActions
    const composerTextareaProps = useMemo(
        () => ({
            ...mentionTextareaProps,
            onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => {
                mentionTextareaProps.onKeyDown(event)
                onComposerKeyDown(event)
            },
        }),
        [mentionTextareaProps, onComposerKeyDown]
    )
    const messageFeedback = useMessageFeedback(sessionId)
    const continueInterruptedRun = useCallback(() => sendMessage({ text: t('continueWhereLeftOff') }), [sendMessage, t])

    const pickTaskBackUp = useCallback(() => {
        clearFailure()
        continueInterruptedRun()
    }, [clearFailure, continueInterruptedRun])
    const { resumeAfterUpgrade, trialUpgrade } = useResumeAfterUpgrade({ coworker: agentName, sessionId, upgradeLanded: workspace?.subscription_status !== 'trialing' && creditHasRoom, resumePicks: models.resumePicks, pickTaskBackUp })
    const canRetry = messages.some(message => message.role === 'user')
    // A message sent to an archived thread: restoring it sends that message again.
    const restoreAndRetry = useCallback(async () => {
        if (!sessionId) return
        const restored = await restoreConversationAction(sessionId)
        if (restored.ok) retryLastTurn()
    }, [sessionId, retryLastTurn])

    const authorIds = useMemo(() => [...new Set(authorTurnsOf(shown).flatMap(turn => (turn.authorId ? [turn.authorId] : [])))], [shown])
    const profileOf = useMemberProfiles(workspace?.id, authorIds)
    // A passage of the person is theirs; one of another member of a shared conversation is named.
    const quotedAuthorOf = useCallback(
        (side: QuoteSide, messageId: string) => {
            if (side === 'assistant') return agentName
            const message = messagesRef.current.find(item => item.id === messageId)
            const messageAuthor = message ? authorIdOf(message) : undefined
            if (!messageAuthor || messageAuthor === authorId) return QUOTE_FROM_USER
            return authorShortName(profileOf(messageAuthor) ?? FORMER_MEMBER)
        },
        [agentName, authorId, profileOf, messagesRef]
    )
    const quoteReply = useQuoteReply({ rootRef: chatRootRef, authorOf: quotedAuthorOf, focusComposer, stopFollowing, conversationKey: sessionId })

    const displayedError = runError || (error && !reconnecting) ? unwrapChatError(runError ?? error?.message) : null
    const errorKind = displayedError === null ? null : classifyChatError(displayedError)
    const limitResumesAt = useSessionLimitPause(sessionId, resumesByItself(errorKind), () => {
        replayedRunErrorRef.current = null
        clearFailure()
    })
    const outOfPaidCredit = useMemo(() => turnRanOutOfPaidCredit(messages), [messages])

    const queue = useCoworkerQueue({ active, sessionId, queue: queueState, status, busy: showLoader, stopping, uploading, hasError: displayedError !== null, attachRunId, activeRunIdRef, snapshotRun, composerRef, conversationRef, send: sendMessage, stopRun, clearFailure, askNotificationPermission, onMessageSent })

    const voice = useVoiceDrafts({ conversation: sessionId ?? uid, bornIn: uid, newThreadOf: sessionId || threadFeed ? undefined : agentId, adoptThread: onSessionCreated, target: uploadTarget, messages, status, read: !historyAwaited, queued: queueState.queue, deliver: text => (showLoader || !sendMessage({ text }) ? queue.enqueue(text) : onMessageSentRef.current?.()) })
    useEffect(() => {
        takeBackVoiceRef.current = voice.takeBack
    }, [voice.takeBack])

    // A request for the Rerun team leaves the composer in place: the person may skip it by just
    // going on with the conversation, and an approval another member answers keeps it, held.
    const composerKept = !pendingHitl || pendingHitl.kind === 'feature' || composer.held
    const footerVisible = composerKept || !!call || !!alert.pendingAlert || skillProposals.pinned.length > 0
    // A quote goes to the composer: none while it is away (a question, the install's gate, a call).
    const composerHoldsField = composerKept && !showInstallGate && !call
    const canQuote = active && composerHoldsField
    if (sideOffered !== composerHoldsField) setSideOffered(composerHoldsField)
    const quoteSelection = useQuoteSelection({ rootRef: chatRootRef, scroller, enabled: canQuote, onQuote: quoteReply.quoteFrom })

    const takeoverAsk = pendingHitl?.kind === 'takeover' ? { callId: pendingHitl.toolCallId, request: pendingTakeover(pendingHitl.input) } : null
    const screen = useChatScreenSlot(messages, showLoader, !!takeoverAsk)
    const featureRequestConversation = useMemo(() => ({ sessionId: sessionId ?? null, scope: 'agent' as const }), [sessionId])
    const coworkerBelow = showLoader && !stepGroupShowsActivity(shown.at(-1)) && !screen.onThread
    const activityLoader = coworkerBelow ? <ChatActivityLoader agentId={agentId} message={shown.at(-1)} /> : null
    const modelSlot = <ModelSelector agentId={agentId} agentName={agentName} conversationId={conversationId} pickerKey={uid} {...models.selectorReports} />
    const switchModelAndContinue = features.modelPicker ? models.switchModelAndContinue : undefined
    const dockedMeeting = latestStartedMeeting(messages)
    const liveTaskRun = useLiveTaskRun(sessionId, messages)

    return (
        <FeatureRequestConversationProvider value={featureRequestConversation}>
            <div ref={chatRootRef} data-chat-scrolled={active && scrollEdges.top > 0 ? '' : undefined} data-quote-enabled={canQuote || undefined} className="relative flex flex-1 flex-col overflow-hidden">
                {/* An opened conversation lands on its latest message without scrolling the history
                    in front of the user. */}
                <QuoteReplyContext value={canQuote ? quoteReply.context : null}>
                    <Conversation className="flex-1" contextRef={conversationRef} initial="instant">
                        <div className="h-full" style={{ maskImage: scrollMask, WebkitMaskImage: scrollMask }}>
                            <ConversationContent className={cn(CHAT_THREAD_COLUMN, 'pt-[var(--chat-top,1rem)]')}>
                                {historyAwaited && !lastKnown && <SkeletonChat className="py-2" />}
                                <OlderMessagesEdge rootRef={scrollRef} {...generalWindow.edge} />
                                {!historyAwaited && !conversation.conversationWindow.olderLeft && opening}
                                <ChatTranscript
                                    messages={shown}
                                    agentId={agentId}
                                    agentName={agentName}
                                    sessionId={sessionId}
                                    streaming={status === 'streaming' || status === 'submitted'}
                                    showLoader={showLoader}
                                    coworkerBelow={coworkerBelow}
                                    historyAwaited={historyAwaited && !lastKnown}
                                    windowStart={generalWindow.windowStart}
                                    olderLeft={conversation.conversationWindow.olderLeft}
                                    hitlPending={!!pendingHitl}
                                    pendingHitlToolCallId={lastKnown ? findPendingHitl(lastKnown)?.toolCallId : pendingHitl?.toolCallId}
                                    pendingMcpSignIn={pendingHitl?.kind === 'mcp' ? pendingMcpSignIn(pendingHitl.input).name : undefined}
                                    pendingAlertToolCallId={alert.pendingAlert?.toolCallId ?? undefined}
                                    quickRepliesOpen={!lastKnown && !showLoader && !pendingHitl && !alert.pendingAlert && displayedError === null}
                                    activeRunId={activeRunIdRef.current}
                                    installing={setup?.pending === true}
                                    wrap={messageActions.wrap}
                                    selectedId={messageActions.selectedId}
                                    onSendMessage={sendMessage}
                                    onDraftReply={draftReply}
                                    onRegenerate={handleRegenerate}
                                    onRateMessage={messageFeedback.rate}
                                    votes={messageFeedback.votes}
                                    skillProposals={skillProposals.proposals}
                                    decidingProposalId={skillProposals.pendingId}
                                    onDecideProposal={skillProposals.decide}
                                    pinnedProposalIds={skillProposals.pinnedIds}
                                    mentions={mentionTokens}
                                    threads={threadFeed?.threads}
                                    threadActivities={threadActivities}
                                    onOpenThread={openThread}
                                    profileOf={profileOf}
                                    routineRuns={routineRuns}
                                />
                                {shown.length === 0 && voice.drafts.length === 0 && !threadFeed?.threads.length && !suppressEmptyState && !liveTaskRun && !historyAwaited && !showInstallGate && (
                                    <CoworkerEmptyState agentId={agentId} onSuggestion={text => sendMessage({ text })} />
                                )}
                                {pendingHitl && pendingHitl.kind !== 'takeover' && <AgentChatPendingHitl key={pendingHitl.toolCallId} pending={pendingHitl} agentId={agentId} agentName={agentName} sessionId={sessionId} blockRef={pendingHitlRef} questionFormRef={questionFormRef} textareaRef={inputRef} textareaProps={mentionTextareaProps} send={sendMessage} submitSpend={submitSpend} dismiss={dismissHitl} />}
                                {screen.shown && (
                                    <ChatScreen
                                        agentId={agentId}
                                        active={active}
                                        site={screenSite(messages, takeoverAsk?.request.url ?? null)}
                                        takeoverAsk={takeoverAsk}
                                        onTakeoverDone={summary => sendMessage({ text: summary }, takeoverAsk ? { body: { answering: takeoverAsk.callId } } : undefined)}
                                        onTakeoverSkip={() => sendMessage({ text: HITL_CANCELLED.takeover }, takeoverAsk ? { body: { answering: takeoverAsk.callId } } : undefined)}
                                        scroller={scroller}
                                        floatingHost={chatRoot}
                                        arriveRef={takeoverAsk ? pendingHitlRef : undefined}
                                        fallback={activityLoader}
                                        onScreenOnThread={screen.setOnThread}
                                    />
                                )}
                                {!screen.shown && activityLoader}
                                {outOfPaidCredit && !budgetNotice.closed && !showLoader && displayedError === null && (
                                    <Message from="assistant">
                                        {/* Paid data only runs on Rerun credit: connecting a Claude or ChatGPT plan would not buy it. */}
                                        <MessageContent>
                                            <BudgetExhaustedNotice {...budgetNotice} trialing={budgetNotice.trialing || resumeAfterUpgrade} {...trialUpgrade} />
                                        </MessageContent>
                                    </Message>
                                )}
                                {displayedError !== null && errorKind !== null && (
                                    <ConversationErrorNotice
                                        error={{ kind: errorKind, message: displayedError }}
                                        limitResumesAt={limitResumesAt}
                                        limit={{ onSwitchModel: switchModelAndContinue, switchDisabledReason: models.switchDisabledReason }}
                                        budget={{ onConnectProvider: features.aiProviders ? models.connectProvider : undefined, ownConnection: features.modelPicker ? models.runOnOwnConnection : undefined, trialing: budgetNotice.trialing || resumeAfterUpgrade, ...trialUpgrade }}
                                        provider={{ onSwitchModel: errorKind === 'usage_limit' ? switchModelAndContinue : features.modelPicker ? models.switchModel : undefined, switchDisabledReason: models.switchDisabledReason, onReconnect: features.aiProviders ? models.reconnectProvider : undefined, onStopRun: handleStop, onContinue: continueInterruptedRun, onRetry: canRetry ? retryLastTurn : undefined, onNewConversation, onRestore: sessionId ? () => void restoreAndRetry() : undefined }}
                                    />
                                )}
                                <VoiceDraftList drafts={voice.drafts} send={!composerHoldsField ? undefined : composer.gate.ready ? voice.send : composer.gate.onBlocked} discard={voice.discard} />
                            </ConversationContent>
                        </div>
                        <ConversationScrollButton pending={pendingCue} />
                    </Conversation>
                </QuoteReplyContext>
                {quoteSelection.pending && <QuoteSelectionPill pending={quoteSelection.pending} onReply={quoteSelection.take} />}
                {messageActions.dialog}
                <MessageFeedbackDialog open={messageFeedback.dialogOpen} rating={messageFeedback.dialogRating} onOpenChange={messageFeedback.onDialogOpenChange} onSubmit={messageFeedback.submitDetails} />

                {mentionMenu && mentionMenuPlace && <div className="absolute" style={mentionMenuPlace}>{mentionMenu}</div>}
                {aboveComposer}
                {footerVisible && (
                    <AgentChatFooter
                        agentId={agentId}
                        alert={alert.pendingAlert ? { message: alert.pendingAlert.message, at: alert.alertAt, pending: alert.acknowledging, onAcknowledge: () => void alert.acknowledgeAlert(), onRunAnyway: alert.pendingAlert.held ? () => void alert.runHeldAnyway() : undefined, runningAnyway: alert.runningAnyway } : null}
                        proposals={{ proposals: skillProposals.pinned, pendingId: skillProposals.pendingId, onDecide: skillProposals.decide }}
                        routineOffer={<RoutineOfferDock agentId={agentId} sessionId={sessionId ?? null} runStatus={status} />}
                        meeting={dockedMeeting && <MeetingCard key={dockedMeeting.meetingId} started={dockedMeeting} docked />}
                        field={
                            call
                                ? { key: 'call', content: <LiveCall agentId={agentId} name={agentName} callId={call.id} messages={messages} busy={status === 'submitted' || status === 'streaming' || stopping} error={error} send={sendMessage} stop={handleStop} onScreen={onScreen} onReveal={call.onReveal} onEnd={call.onEnd} /> }
                                : !composerKept
                                  ? null
                                  : showInstallGate
                                    ? {
                                          key: 'install-gate',
                                          content: (
                                              <InstallGate
                                                  agentId={agentId}
                                                  agentName={agentName}
                                                  apps={installApps}
                                                  inProgress={!!setup?.sessionId && setup.sessionId !== sessionId}
                                                  onContinue={() => setup?.sessionId && onOpenInstall?.(setup.sessionId)}
                                                  disabled={status === 'streaming' || status === 'submitted'}
                                                  hint={models.modelHint}
                                                  modelSlot={modelSlot}
                                                  onStart={() => {
                                                      if (!models.modelReady) {
                                                          models.blockSend()
                                                          return false
                                                      }
                                                      track('agent_install_started', { agent_id: agentId })
                                                      return sendMessage({ text: buildInstallMessage(setup!.prompt, agentName) })
                                                  }}
                                                  onSkip={() => {
                                                      track('agent_install_skipped', { agent_id: agentId })
                                                      onSetupSkipped?.()
                                                  }}
                                              />
                                          ),
                                      }
                                    : {
                                          key: 'composer',
                                          content: (
                                              <>
                                                  <ChatComposer ref={composerRef} uid={uid} active={active} placeholder={composerPlaceholder} uploadTarget={uploadTarget} status={status} busy={showLoader} onSend={text => sendMessage({ text })} onVoiceMessage={voice.keep} onSent={() => onMessageSentRef.current?.()} onStop={handleStop} onUploadingChange={setUploading} queue={queue} gate={composer.gate} modelSlot={modelSlot} contextSlot={contextStats && <Context usedTokens={contextStats.used} maxTokens={contextWindowOf(contextStats)} usage={contextStats.usage} conversationTokens={conversationTokens} action={generalReset && !showLoader && <ResetGeneralAction onReset={generalReset.request} />} />} textareaRef={inputRef} textareaProps={composerTextareaProps} mentionTokens={mentionTokens} commands={mentionCommands} quote={quoteReply.quote} onClearQuote={quoteReply.clear} onShowQuoteSource={quoteReply.showSource} side={side} />
                                                  <ComposerSubscriptionCta open={!models.hasOwnConnection && features.aiProviders} claudePlanOffered={isClaudePlanOffered(workspace)} grokOffered={models.grokOffered} antigravityOffered={models.antigravityOffered} kimiOffered={models.kimiOffered} onClick={models.connectSubscription} />
                                              </>
                                          ),
                                      }
                        }
                    />
                )}
            </div>
        </FeatureRequestConversationProvider>
    )
}
