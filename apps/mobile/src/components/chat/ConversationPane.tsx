import { FORMER_MEMBER, QUOTE_FROM_USER, approvalApproverId, appendAttachmentsRef, authorShortName, prependQuote, generalWindowOf, generalWindowStart, feedsToExtend, authorIdOf, runUsesScreen, scrollCueOf, buildAttachmentsRef, findPendingHitl, findUnknownPendingCall, needsHuman, quickRepliesOf, quickReplyDraft, type AgentModels, type AgentView, type SessionStatus, classifyChatError, resumesByItself, contextStatsOf, conversationTokensOf } from '@rerun/contracts'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Alert, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { cancelSubRun } from '@/api/chat'
import { modelChip } from '@/api/models'
import { transcribeRecording, uploadChatFile } from '@/api/uploads'
import { useAuth } from '@/auth/AuthProvider'
import { useCaller } from '@/auth/useCaller'
import { useCalls } from '@/call/active-call'
import { setPendingDesktopOpen } from '@/desktop/pending-open'
import { ChatSubject, useChatLook } from '@/lib/chat-look'
import * as Haptics from '@/lib/haptics'
import { LIFTS_BY_SLIDING, useKeyboardLift } from '@/lib/keyboard-height'
import { useStableCallback } from '@/lib/use-stable-callback'
import { askForPushOnce, setConversationOnScreen } from '@/notifications/push'
import { noteRender } from '@/perf/renders'
import { endTiming } from '@/perf/timing'
import type { ChatEndpoints } from '@/chat/endpoints'
import type { FileOwner } from '@/api/files'
import { useConversationDraft, useKeepDraft } from '@/chat/useConversationDraft'
import { useVoiceDrafts } from '@/chat/useVoiceDrafts'
import { useAcknowledgeSeen } from '@/chat/useAcknowledgeSeen'
import { useCoworkerChat } from '@/chat/useCoworkerChat'
import { useMessageTimes } from '@/chat/useMessageTimes'
import { useMessageFeedback } from '@/chat/useMessageFeedback'
import { usePendingAlert } from '@/chat/usePendingAlert'
import { useQueueFlush } from '@/chat/useQueueFlush'
import { useQueuedEdit } from '@/chat/useQueuedEdit'
import { useQueuedMessage } from '@/chat/useQueuedMessage'
import { useSideQuestion } from '@/chat/useSideQuestion'
import { useRoutineOffer } from '@/chat/useRoutineOffer'
import { useRoutineRuns } from '@/chat/useRoutineRuns'
import { useSkillProposals } from '@/chat/useSkillProposals'
import { cachedBoard } from '@/data/local-cache'
import { useMentionComputers } from '@/data/useMentionComputers'
import { useCoworkerSkills } from '@/data/useCoworkerSkills'
import { useMentionMembers } from '@/data/useMentionMembers'
import { foremanLabel, useChiefOfStaff, useForemanName } from '@/data/useForemanName'
import { usePaidSources } from '@/chat/usePaidSources'
import { useCoworkerApprover } from '@/data/useCoworkerAccess'
import { useMemberProfiles } from '@/data/useMemberProfiles'
import { useWorkspaceAgents } from '@/data/useWorkspaceAgents'
import { AppText } from '@/components/ui/AppText'
import { PillButton } from '@/components/ui/PillButton'
import { FADE_OUT } from '@/theme/motion'
import { spacing } from '@/theme/tokens'

import { AttachPanelScope } from './attach/AttachPanel'
import { usePaneRaise } from './attach/usePaneRaise'
import { attachFailureMessage, filePartsOf } from './attachments'
import { FOLDED_HEADER_HEIGHT, HEADER_FADE, useChatHeaderHeight } from './ChatHeader'
import { ChatWallpaper } from './ChatWallpaper'
import { useChatHeaderFold } from './ChatHeaderFold'
import { ReactionsProvider } from './reactions/MessageReactions'
import { useMessagePress } from './reactions/useMessagePress'
import { Composer, type ComposerHandle } from './Composer'
import { ContextRing, contextFiguresOf } from './ContextRing'
import { useChatMachineGate } from './MachineComposerNotice'
import { useErrorCardActions } from './ErrorCard'
import { ConversationFooter } from './ConversationFooter'
import { ConversationSkeleton } from './ConversationSkeleton'
import { ConversationTranscript } from './ConversationTranscript'
import { CoworkerEmptyState, ForemanEmptyState } from './EmptyStates'
import { routeModelKey } from './origins/RunOrigins'
import type { StartedBy } from './origins/StartedByBanner'
import { useComposerAttachments } from './useAttachmentTransfers'
import type { VoiceSender } from './useVoiceMessage'
import { LinkAuthorScope } from './link-origin'
import { PendingHitlPill } from './hitl/PendingHitlPill'
import { RISE_IN, ScrollToEndButton, SINK_OUT } from './ScrollToEndButton'
import { replacesComposer, type AwaitedApprover } from './hitl/registry'
import { HITL_WIDGETS } from './hitl/widgets'
import { foremanMention, mentionAgentsOf, type MentionPeople, type MentionTrigger } from './mentions'
import { runPhase, stepGroupShowsActivity } from './run-phase'
import { FloatingScreen, ScreenMirror } from './screen/FloatingScreen'
import { useScreenInThread } from './screen/useScreenInThread'
import { useTakeoverRequest } from './screen/useTakeoverRequest'
import type { GeneralThreadFeed } from './threads/useGeneralThreads'
import { useThreadActivities } from './threads/useThreadActivities'
import { QuoteBanner, QuoteReplyContext, useQuoteReply, type QuoteSide } from './QuoteReply'
import { useTranscriptWindow } from './transcript-window'
import { transcriptScrollProps } from './transcript-scroll'
import { TranscriptScrollView } from './TranscriptScrollView'
import { useReadAbove } from './useReadAbove'
import { useThreadScroll } from './useThreadScroll'
import { usePullForNewThread } from './pull-new-thread/usePullForNewThread'

// The Chief of Staff has no skill of its own: `/` is not one of its symbols.
const FOREMAN_MENTION_TRIGGERS: readonly MentionTrigger[] = ['@', '#']
export type ChatCoworker = { id: string; kind: 'coworker' | 'foreman'; name: string; role: string; status: AgentView['agent']['status'] }

type ConversationPaneProps = {
    coworker: ChatCoworker
    // Called once per page: a new conversation is named by its first send.
    makeEndpoints: () => ChatEndpoints
    initialSessionId: string | null
    onSessionCreated: (sessionId: string) => void
    models: AgentModels | null
    // What the hub says the conversation waits on. A call the app cannot name is one to answer only
    // when the session waits on a human; a notification is pinned until read.
    status: SessionStatus | null
    // When the run, paused on a spent plan with no backup to take over, carries on by itself.
    limitResumesAt?: string | null
    // The version of the conversation in a list the hub just sent: a transcript kept at it is current.
    updatedAt?: string | null
    onStatusChange: () => void
    // A run that ends moves the plan's limits: the rings of the model chip follow, as on the web.
    onRunFinished?: () => void
    // Where the conversation opens on the web, which draws every block.
    webUrl: string
    // The coworker that opened this conversation on this one, when it was not a person.
    startedBy?: StartedBy | null
    // Sent once the conversation's history is in, the text someone asked from the search.
    initialMessage?: string
    // False where the machine would refuse the upload: the Foreman of a box that predates its files.
    canAttach?: boolean
    // General only: the coworker's threads, each hung under the message it was opened after, read a page
    // at a time like the messages.
    threadFeed?: GeneralThreadFeed
    onOpenThread?: (sessionId: string) => void
    // Floats over the composer.
    aboveComposer?: ReactNode
    // The header over the pane folds as the transcript scrolls down or the keyboard comes up.
    onHeaderFold?: (folded: boolean) => void
    // The message a teammate mentioned the person in: the conversation opens scrolled to it.
    focusMessageId?: string
}

// One conversation on screen: the transcript, what waits on an answer, and the composer.
// The links of every message here open with the coworker who wrote them under the page.
export function ConversationPane(props: ConversationPaneProps) {
    return (
        <LinkAuthorScope author={props.coworker}>
            <AttachPanelScope topBar={FOLDED_HEADER_HEIGHT}>
                <ConversationPaneBody {...props} />
            </AttachPanelScope>
        </LinkAuthorScope>
    )
}

function ConversationPaneBody({ coworker, makeEndpoints, initialSessionId, onSessionCreated, models, status, limitResumesAt = null, updatedAt = null, onStatusChange, onRunFinished, webUrl, startedBy = null, initialMessage, canAttach = true, threadFeed, onOpenThread, aboveComposer, focusMessageId, onHeaderFold }: ConversationPaneProps) {
    noteRender('ConversationPane')
    const { me } = useAuth()
    const caller = useCaller()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileChat.pane')
    const tc = useTranslations('mobileCommon.errors')
    const tComposer = useTranslations('mobileChat.composer')
    const tQuote = useTranslations('mobileChat.quote')
    const tSide = useTranslations('mobileChat.side')
    const tActions = useTranslations('mobileChat.messageActions')
    // Covered by another screen (a thread pushed on its General, a sheet, the coworker's screen opened
    // full size), the conversation is off screen: it lets go of the live screen, as the web hides its
    // thumbnail, marks nothing as seen, and reads its transcript again on the way back if it moved.
    const [focused, setFocused] = useState(true)
    useFocusEffect(
        useCallback(() => {
            setFocused(true)
            return () => setFocused(false)
        }, [])
    )
    const [endpoints] = useState(makeEndpoints)
    // A message the engine refused while a run held the conversation waits behind it, as on the web: one from the
    // queue never left the line, which it leaves once the hub names its run; one typed goes behind what waits.
    const queueRef = useRef<ReturnType<typeof useQueuedMessage> | null>(null)
    const queuedSendRef = useRef(false)
    const chat = useCoworkerChat({
        endpoints,
        initialSessionId,
        knownUpdatedAt: updatedAt,
        onScreen: focused,
        seekId: focusMessageId,
        onSessionCreated,
        onRefused: (text, behindRunId) => (queuedSendRef.current ? behindRunId && queueRef.current?.rebind(behindRunId) : queueRef.current?.enqueue(text, behindRunId)),
        onRunStarted: runId => {
            if (queuedSendRef.current) queueRef.current?.accepted()
            if (queueRef.current?.queue.length) queueRef.current.rebind(runId)
        },
    })
    // The car can call in the very conversation shown here: what was said there is read once the call is over.
    const { placed } = useCalls()
    const calledHere = !!placed?.sessionId && placed.sessionId === chat.sessionId
    const wasCalledHere = useRef(calledHere)
    const callEnded = useEffectEvent(() => void chat.reread())
    useEffect(() => {
        if (wasCalledHere.current && !calledHere) callEnded()
        wasCalledHere.current = calledHere
    }, [calledHere])
    const queue = useQueuedMessage(`${coworker.id}-${chat.sessionId ?? 'new'}`)
    const side = useSideQuestion(caller, { kind: coworker.kind, agentId: coworker.id }, chat.sessionId)
    const proposals = useSkillProposals(chat.sessionId, chat.busy)
    const routineOffer = useRoutineOffer(chat.sessionId, chat.busy)
    const routineRuns = useRoutineRuns(chat.sessionId, chat.busy)
    // A decision lifts the wait the proposal raised on the session, as on the web.
    const statusChanged = useStableCallback(onStatusChange)
    const runFinished = useStableCallback(() => onRunFinished?.())
    const wasBusy = useRef(chat.busy)
    useEffect(() => {
        if (wasBusy.current && !chat.busy && !chat.error) runFinished()
        wasBusy.current = chat.busy
    }, [chat.busy, chat.error, runFinished])
    const { proposals: proposalsById, pinned: pinnedProposals, pinnedIds, pendingId: pendingProposalId, decide: decideProposal } = proposals
    const skillProposals = useMemo(() => ({ proposals: proposalsById, pinned: pinnedProposals, pinnedIds, pendingId: pendingProposalId, decide: (proposalId: string, decision: 'accept' | 'dismiss') => decideProposal(proposalId, decision).then(statusChanged) }), [proposalsById, pinnedProposals, pinnedIds, pendingProposalId, decideProposal, statusChanged])
    const feedback = useMessageFeedback(chat.sessionId, coworker.kind === 'foreman' ? 'foreman' : 'agent')
    useLayoutEffect(() => {
        queueRef.current = queue
    })
    const conversation = chat.sessionId ?? (threadFeed ? 'general' : 'new')
    const [draft, setDraft, keptDraft] = useConversationDraft(me?.workspace.id, coworker.id, conversation)
    const composer = useRef<ComposerHandle>(null)
    const machine = useChatMachineGate()
    const { attachments, setAttachments, takeAll, upload } = useComposerAttachments(caller ? (file, signal) => uploadChatFile(caller, coworker.id, file.uri, file.name, signal) : undefined)
    const [uploading, setUploading] = useState(false)
    // A tap lands before the re-render that marks the files as on their way: the ref holds them back at once.
    const uploadingRef = useRef(false)
    const [footerHeight, setFooterHeight] = useState(0)
    const thread = useThreadScroll({ history: chat.history, messageCount: chat.messages.length, focusMessageId, topInset: insets.top, footerHeight })
    const { scroll, stick } = thread

    const { covered, raise } = usePaneRaise(insets.bottom)

    const lastAssistant = chat.messages.findLastIndex(message => message.role === 'assistant')
    const messageTimes = useMessageTimes(chat.messages)
    // General reads its messages and its threads a page at a time each, and shows nothing older than the
    // feed that has read the least far back: the messages above wait for the threads of their time.
    const feeds = useMemo(() => (threadFeed ? [{ oldest: messageTimes[0] ?? null, olderLeft: chat.olderLeft }, { oldest: threadFeed.threads.at(-1)?.createdAt ?? null, olderLeft: threadFeed.olderLeft }] : null), [threadFeed, messageTimes, chat.olderLeft])
    const windowStart = feeds ? generalWindowStart(feeds) : null
    const generalWindow = useMemo(() => generalWindowOf(messageTimes, threadFeed?.threads ?? [], windowStart), [messageTimes, threadFeed?.threads, windowStart])
    const { firstMessage } = generalWindow
    const shownMessages = useMemo(() => (firstMessage > 0 ? chat.messages.slice(firstMessage) : chat.messages), [chat.messages, firstMessage])
    const threadRows = useMemo(() => ({ leading: generalWindow.placement.leading, after: new Map([...generalWindow.placement.after].map(([index, rows]) => [index - firstMessage, rows])) }), [generalWindow, firstMessage])
    const loadingOlder = chat.loadingOlder || !!threadFeed?.loadingOlder
    const readOlder = () => {
        if (!feeds) return void chat.loadOlder()
        const [readMessages, readThreads] = feedsToExtend(feeds)
        if (readMessages) void chat.loadOlder()
        if (readThreads) void threadFeed?.loadOlder()
    }
    const openThread = useStableCallback((sessionId: string) => onOpenThread?.(sessionId))
    const isForeman = coworker.kind === 'foreman'
    // The Foreman is the person's own assistant: nobody else writes there, so nothing is signed.
    const authorIds = isForeman ? [] : [...new Set(chat.messages.flatMap(message => authorIdOf(message) ?? []))]
    const profileOf = useMemberProfiles(authorIds)
    const authorOf = useCallback((authorId: string) => (isForeman ? undefined : profileOf(authorId)), [isForeman, profileOf])
    const startedByName = startedBy?.name
    const startedByAgentId = startedBy?.agentId ?? null
    const banner = useMemo(() => (startedByName ? { agentId: startedByAgentId, name: startedByName } : null), [startedByAgentId, startedByName])
    const ownerKey = JSON.stringify(endpoints.fileOwner(chat.sessionId))
    const fileOwner = useMemo(() => JSON.parse(ownerKey) as FileOwner, [ownerKey])
    const transcriptWindow = useTranscriptWindow(shownMessages)
    const above = useReadAbove(chat.sessionId, () => {
        if (transcriptWindow.hasEarlier) transcriptWindow.showEarlier()
        else if (chat.olderLeft || threadFeed?.olderLeft) readOlder()
    })
    const [dismissedCallId, setDismissedCallId] = useState<string | null>(null)
    // A live call never reads `idle` (it goes `working`, then `awaiting_*`): an idle session is one whose
    // block was closed, and it stays closed across a reload, as on the web.
    // A transcript kept from the last visit may hold a question answered since, on the web or by a
    // teammate: what acts on the run waits for the hub's own copy.
    const settled = chat.fresh && !chat.busy && !chat.error
    const pending = !settled || status === 'idle' ? null : findPendingHitl(chat.messages, dismissedCallId)
    // An approval addressed to another member is theirs alone: the card reads as a line, and nothing
    // sent here under it would be taken (the engine refuses it), so the composer stays, held. Only a
    // card naming the approver the coworker has now counts, the engine frees the others; until that
    // setting is known the card is drawn neither way.
    const approverId = pending?.kind === 'approval' ? approvalApproverId(pending.input) : null
    const addressedElsewhere = approverId !== null && approverId !== me?.user.id
    const coworkerApprover = useCoworkerApprover(coworker.id, addressedElsewhere)
    const approverProfile = useMemberProfiles(addressedElsewhere ? [approverId] : [])(approverId ?? '')
    const awaitedApprover: AwaitedApprover = !addressedElsewhere ? null : coworkerApprover === undefined ? 'resolving' : coworkerApprover?.id !== approverId ? null : approverProfile && approverProfile !== FORMER_MEMBER ? approverProfile : { id: approverId, name: coworkerApprover.name }
    const composerReplaced = !awaitedApprover && replacesComposer(pending, HITL_WIDGETS)
    // A request to the Rerun team is sent from its card: the composer under it stays the plain one.
    const answersBlock = pending !== null && pending.kind !== 'feature'
    // Scrolled up past the whole block: the cue says what waits down the thread, as on the web.
    const blockOutOfSight = pending !== null && thread.blockHeight > 0 && thread.pastBlock
    const waitingOnHuman = status !== null && status !== 'error' && needsHuman(status)
    const { alert, readInPlace, acknowledge, runHeld } = usePendingAlert({ caller, chat, status, settled, onStatusChange })
    const unknownCall = pending || alert || !settled || !waitingOnHuman ? null : findUnknownPendingCall(chat.messages)
    const replies = !settled || pending || unknownCall || lastAssistant < 0 || lastAssistant !== chat.messages.length - 1 ? [] : quickRepliesOf(chat.messages[lastAssistant])
    // While a run holds the conversation, what the person sends waits behind it and leaves once the run ends, the web's queue.
    const send = (text: string, files?: Parameters<typeof chat.send>[1], answering?: string) => {
        stick(true)
        if (chat.busy) {
            queue.enqueue(text, chat.activeRunId())
            return
        }
        queuedSendRef.current = false
        return answering ? chat.send(text, files, { answering }) : chat.send(text, files)
    }

    const { drafts, keep: keepVoice, send: sendVoice, discard } = useVoiceDrafts({
        conversation: `${coworker.id}-${conversation}`,
        bornIn: threadFeed && `${coworker.id}-general`,
        newThreadOf: chat.sessionId || threadFeed ? undefined : coworker.id,
        openThread,
        caller,
        owner: fileOwner,
        messages: chat.messages,
        status: chat.status,
        queued: queue.queue,
        shown: chat.history === 'ready',
        read: chat.fresh,
        reread: chat.reread,
        deliver: text => void send(text),
    })
    // A question that takes the composer's place is answered first.
    const voiceDraftActions = { send: composerReplaced ? undefined : sendVoice, discard }
    // A General with no message yet but threads already opened shows them, not the empty state, as on the web.
    const empty = chat.history === 'ready' && chat.messages.length === 0 && !chat.busy && threadRows.leading.length === 0 && drafts.length === 0
    // The empty state is centered in the room the keyboard leaves: it is not slid under the header.
    const lift = useKeyboardLift(covered, insets.bottom, !empty)
    const raisedAtRest = empty ? 0 : raise
    // A takeover the app can draw is asked on the screen it is about, not in a block of its own.
    const takeoverPending = pending?.kind === 'takeover' && composerReplaced ? pending : null
    const runOnScreen = useMemo(() => runUsesScreen(chat.messages), [chat.messages])
    // The live screen stands in for the run's status while the run works on it.
    const screenShown = chat.history === 'ready' && ((chat.busy && runOnScreen) || !!takeoverPending)
    const headerFold = useChatHeaderFold(raise > 0, onHeaderFold)
    const headerHeight = useChatHeaderHeight()
    const liveScreen = useScreenInThread({ agentId: coworker.id, shown: screenShown, takeover: !!takeoverPending, focused, raisedAtRest, topInset: insets.top, footerHeight })
    const { screen } = liveScreen
    const phase = runPhase(chat.status, chat.messages.at(-1))

    const sessionId = chat.sessionId
    useEffect(() => {
        if (focused && chat.fresh) endTiming('chat fresh', `${chat.messages.length} messages`)
    }, [focused, chat.fresh, chat.messages.length])
    useEffect(() => {
        if (!focused) return
        setConversationOnScreen(sessionId)
        return () => setConversationOnScreen(null)
    }, [sessionId, focused])

    const takeover = useTakeoverRequest(coworker.id, coworker.name, takeoverPending, text => send(text, undefined, isForeman || !takeoverPending ? undefined : takeoverPending.toolCallId))
    const takeControl = () => {
        if (takeover) return takeover.onOpen()
        setPendingDesktopOpen({ agentId: coworker.id, name: coworker.name })
        router.push({ pathname: '/desktop', params: { agent: coworker.id } })
    }

    // A run the hub could not stop goes on on the machine: the chat follows it again and says so.
    const stopRun = async () => {
        if (!(await chat.stop())) Alert.alert(t('stopRunFailed'), tc('tryAgainShortly'))
    }
    const followQueued = useStableCallback(() => stick(true))
    const { queued, stopping, sendNow: sendQueuedNow, release: releaseQueued } = useQueueFlush({ queue, chat, status, draft, setDraft, uploading, queuedSendRef, onFlush: followQueued, stopRun })

    const askedRef = useRef(false)
    useEffect(() => {
        if (!initialMessage || askedRef.current || chat.history !== 'ready') return
        askedRef.current = true
        send(initialMessage)
    })

    const cue = scrollCueOf({ pending: pending !== null, pendingInView: !blockOutOfSight, atBottom: thread.atBottom })

    // A reply that announces a value the user still has to type is finished in the composer, as on the web.
    const pickReply = (reply: string) => {
        const draftReply = quickReplyDraft(reply)
        if (!draftReply) return void submit(reply)
        setDraft(draftReply)
        composer.current?.focus()
    }

    // The message names the paths of its files, as on the web, and shows them from the phone until the
    // transcript comes back.
    const sendWithAttachments = async (text: string) => {
        const arrived = await takeAll()
        if (!text && arrived.length === 0) return
        setQuote(null)
        if (arrived.length === 0) return void send(prependQuote(text, quote))
        send(prependQuote(appendAttachmentsRef(text, buildAttachmentsRef(arrived.map(({ path }) => path))), quote), filePartsOf(arrived.map(({ file }) => file)))
    }

    // Files that did not arrive stay in the composer, and the person is told.
    const whileUploading = async <T,>(carry: () => Promise<T>): Promise<T> => {
        uploadingRef.current = true
        setUploading(true)
        try {
            return await carry()
        } catch (error) {
            Alert.alert(t('attachFailed'), attachFailureMessage(error))
            throw error
        } finally {
            uploadingRef.current = false
            setUploading(false)
        }
    }

    const submit = async (text: string) => {
        const message = text.trim()
        if (queuedEdit.editingId) return queuedEdit.save(message)
        if (messageActions.editingId) {
            if (message && (await messageActions.sendEdit(message))) restoreDraft()
            return
        }
        if (side.mode) {
            if (!message) return
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
            setDraft('')
            side.ask(message)
            return
        }
        if (!message && attachments.length === 0 && !quote) return
        if (uploadingRef.current) return
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
        if (caller) askForPushOnce(caller).catch(() => {})
        if (attachments.length === 0 || !caller) {
            setDraft('')
            setQuote(null)
            send(prependQuote(message, quote))
            return
        }
        await whileUploading(() => sendWithAttachments(message)).then(() => setDraft(''), () => {})
    }

    // A voice message carries the attachments and the quote picked before it, their marker after its own, as
    // on the web. On the side it is a dictation: no audio kept, only the question.
    const voice: VoiceSender | undefined = !caller
        ? undefined
        : side.mode
          ? { transcribe: uri => transcribeRecording(caller, uri), send: async text => side.ask(text) }
          : {
                keep: recording => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
                    askForPushOnce(caller).catch(() => {})
                    stick(true)
                    keepVoice(recording, { quote, attachments: async () => (attachments.length === 0 ? [] : (await whileUploading(takeAll)).map(({ path }) => path)) })
                    setQuote(null)
                },
            }

    const model = modelChip(models, label => t('defaultModel', { model: label }), t('smartRouting'))
    const contextStats = useMemo(() => contextStatsOf(chat.messages, chat.usageSeed, model?.id), [chat.messages, chat.usageSeed, model?.id])
    const conversationTokens = useMemo(() => conversationTokensOf(chat.messages, chat.usageSeed), [chat.messages, chat.usageSeed])
    const contextFigures = useChatLook().look.contextGauge && contextStats ? contextFiguresOf(contextStats, conversationTokens) : null

    const skills = useCoworkerSkills(isForeman ? null : coworker.id)
    const mentionComputers = useMentionComputers()
    const workspaceAgents = useWorkspaceAgents()
    const boxes = me ? (cachedBoard(me.workspace.id).read()?.boxes ?? []) : []
    const [foremanName, chiefOfStaff] = [useForemanName(), useChiefOfStaff()]
    const coworkerMentions = workspaceAgents ? mentionAgentsOf(workspaceAgents, boxes, isForeman ? null : coworker.id) : null
    const mentionAgents = coworkerMentions && !isForeman && chiefOfStaff ? [foremanMention(foremanLabel(foremanName)), ...coworkerMentions] : coworkerMentions
    const mentionMembers = useMentionMembers(isForeman ? null : coworker.id)
    const coworkerBoxId = workspaceAgents?.find(agent => agent.id === coworker.id)?.spaceId
    const selfId = me?.user.id ?? null
    const mentionPeople: MentionPeople | null = mentionMembers.some(member => member.id !== selfId) ? { members: mentionMembers, boxName: boxes.find(box => box.id === coworkerBoxId)?.name ?? '', selfId } : null
    const errorActions = useErrorCardActions(coworker.id, models, 'chat')
    // The failure of the run this screen followed, or else the one the newest run stopped on before it was opened.
    const shownError = chat.error?.message ?? chat.replayedError ?? null
    useAcknowledgeSeen({ caller, sessionId: chat.sessionId, status, shown: chat.fresh && !chat.busy && chat.history === 'ready' && (status === 'error' ? shownError !== null : readInPlace), focused, onAcknowledged: statusChanged })
    // Paused on its plan or waiting for its endpoint: the line stands for the error, seen stop or opened afterwards.
    const limitPaused = !!limitResumesAt && !chat.busy && (shownError === null || resumesByItself(classifyChatError(shownError)))
    // The pause lifted: the engine carries the run on, which the chat follows instead of the limit. A
    // pause that ended on the limit after all leaves the conversation in error, and the card stays.
    const pausedUntil = useRef(limitResumesAt)
    const followResumedRun = useEffectEvent(() => {
        chat.clearError()
        chat.retry()
    })
    useEffect(() => {
        const wasPaused = pausedUntil.current
        pausedUntil.current = limitResumesAt
        if (wasPaused && !limitResumesAt && status !== 'error') followResumedRun()
    }, [limitResumesAt, status])
    const openModel = errorActions.onSwitchModel
    const stopTask = useStableCallback((taskId: string) => {
        const runId = chat.activeRunId()
        if (caller && runId) cancelSubRun(caller, coworker.id, runId, taskId).catch(() => Alert.alert(t('stopTaskFailed'), tc('tryAgainShortly')))
    })
    // A passage of the person is theirs; one of another member of a shared conversation is named.
    const quotedAuthorOf = (side: QuoteSide, messageId: string) => {
        if (side === 'assistant') return coworker.name
        const message = chat.messages.find(item => item.id === messageId)
        const authorId = message ? authorIdOf(message) : undefined
        if (!authorId || authorId === me?.user.id) return QUOTE_FROM_USER
        return authorShortName(authorOf(authorId) ?? FORMER_MEMBER)
    }
    const { quote, setQuote, showSource: showQuoteSource, replyTo, context: quoteReply } = useQuoteReply({ sessionId: chat.sessionId, authorOf: quotedAuthorOf, scroll, scrollOffset: thread.scrollOffset, onLeaveEnd: () => stick(false), focusComposer: () => composer.current?.focus() })
    const replaceDraft = useStableCallback((text: string) => {
        composer.current?.dropCorrection(text)
        setDraft(text)
    })
    const editInComposer = (text: string) => {
        replaceDraft(text)
        composer.current?.focus()
    }
    const restoreDraft = () => replaceDraft(keptDraft?.read() ?? '')
    // The composer holds one message to rewrite at a time: opening one, sent or waiting, lets go of the other.
    const editSent = (text: string) => {
        queue.cancelEdit()
        editInComposer(text)
    }
    const { actions: messageActions, ...press } = useMessagePress({ chat, caller, endpoints, agentId: coworker.id, coworkerName: coworker.name, onEdit: editSent, replyTo, onOpenThread: openThread, foreman: isForeman, memberId: me?.user.id ?? null })
    const cancelEdit = () => {
        messageActions.cancelEdit()
        restoreDraft()
    }
    const editQueued = (text: string) => {
        messageActions.cancelEdit()
        editInComposer(text)
    }
    const queuedEdit = useQueuedEdit({ queue, busy: chat.busy, openInComposer: editQueued, restoreDraft, release: releaseQueued })
    const editing = queuedEdit.editingId ? { detail: queuedEdit.files.join(', '), onCancel: queuedEdit.cancel } : messageActions.editingId ? { detail: tActions('editHint'), onCancel: cancelEdit } : null
    useKeepDraft(keptDraft, draft, editing !== null)
    // A coworker's reply asked again replaces it in the engine; the Chief of Staff's route only appends.
    const regenerate = useStableCallback(() => {
        const lastReply = chat.messages.findLast(message => message.role === 'assistant')
        if (isForeman || !lastReply) return void chat.regenerate()
        void messageActions.regenerateReply(lastReply.id)
    })
    // The names of the connections a route line names, keyed on the names alone: the models are read again
    // after every run, their plan usage moving, and a new object here would draw every message again.
    const connectionNamesKey = models?.groups.map(group => `${group.connectionId}\u0000${group.label}`).join('\u0001') ?? ''
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the names matter, and the key holds them all
    const connectionNames = useMemo(() => new Map(models?.groups.map(group => [group.connectionId, group.label])), [connectionNamesKey])
    // The names of their models, the ones a custom endpoint gives included, on the same terms.
    const modelNamesKey = models?.groups.flatMap(group => group.models.map(model => `${group.connectionId}\u0000${model.id}\u0000${model.label}`)).join('\u0001') ?? ''
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the names matter, and the key holds them all
    const modelNames = useMemo(() => new Map(models?.groups.flatMap(group => group.models.map(model => [routeModelKey(group.connectionId, model.id), model.label] as const))), [modelNamesKey])
    const coworkerBelow = chat.busy && !liveScreen.inThread && !stepGroupShowsActivity(chat.messages.at(-1))
    const threadActivities = useThreadActivities(caller, coworker.id, threadFeed?.threads, focused)
    const transcript = { messages: shownMessages, busy: chat.busy, coworkerBelow, awaitsReply: !!pending, agentId: isForeman ? null : coworker.id, coworkerName: coworker.name, connectionNames, modelNames, fileOwner, hiddenCallId: alert?.toolCallId ?? null, skillProposals, onStopTask: stopTask, onRegenerate: pending ? undefined : regenerate, ratingOf: feedback.ratingOf, onRate: feedback.rate, paidSourcesByTurn: usePaidSources(chat.messages), authorOf, startedBy: banner, threadRows, threadActivities, onOpenThread: openThread, onMessageActions: press.open, focusMessageId, focusRef: thread.focusRef, routineRuns, olderLeft: chat.olderLeft }
    const placeholder = answersBlock || unknownCall ? t('answerPlaceholder', { name: coworker.name }) : side.mode ? tSide('placeholder', { name: coworker.name }) : quote ? tQuote('placeholder') : tComposer('request')

    const pullsNewThread = chat.history === 'ready' && chat.sessionId !== null && !empty && !chat.busy && !answersBlock && !unknownCall
    const newThread = usePullForNewThread({ enabled: pullsNewThread, agentId: coworker.id, overGeneral: !!threadFeed })

    const timeChatOpen = () => {
        if (focused && chat.history === 'ready') endTiming('chat open', `${chat.messages.length} messages, ${chat.fresh ? 'from the hub' : 'kept on the phone'}`)
    }

    return (
        <ChatSubject agentId={isForeman ? null : coworker.id}>
        <QuoteReplyContext value={quoteReply}>
            <ReactionsProvider value={press.scope}>
                <Animated.View style={[{ flex: 1, paddingBottom: LIFTS_BY_SLIDING ? insets.bottom : 0 }, lift]}>
                    <View style={{ flex: 1, justifyContent: 'flex-end' }}>
                        <ChatWallpaper />
                        <TranscriptScrollView scrollRef={scroll} endOffset={thread.endOffset} handlers={transcriptScrollProps({ thread, header: headerFold, above, liveScreen, newThread, readsAbove: chat.history === 'ready' && !loadingOlder, onContentSize: timeChatOpen })} pull={newThread} raisedAtRest={raisedAtRest} footerHeight={footerHeight} overflows={thread.overflows} paddingTop={insets.top + headerHeight + spacing.lg} centered={empty}>
                            {chat.history === 'loading' && <ConversationSkeleton />}
                            {chat.history === 'error' && (
                                <View style={{ alignItems: 'center', gap: spacing.md }}>
                                    <AppText variant="callout" tone="muted">
                                        {t('loadFailed')}
                                    </AppText>
                                    <PillButton label={t('retry')} variant="secondary" onPress={chat.retry} />
                                </View>
                            )}
                            {empty && <Animated.View exiting={FADE_OUT}>{isForeman ? <ForemanEmptyState compact={raise > 0} onSend={submit} onPrefill={setDraft} /> : <CoworkerEmptyState asleep={coworker.status === 'offline'} onSend={submit} />}</Animated.View>}
                            {chat.history === 'ready' && !empty && (
                                <ConversationTranscript
                                    chat={chat} coworker={coworker} transcript={transcript} shown={transcriptWindow} loadingOlder={loadingOlder}
                                    thread={thread} liveScreen={liveScreen} takeover={takeover} takeoverPending={takeoverPending} onTakeControl={takeControl}
                                    pending={pending} awaitedApprover={awaitedApprover} unknownCall={unknownCall} webUrl={webUrl} caller={caller} upload={canAttach ? upload : undefined}
                                    onAnswer={(text, toolCallId) => send(text, undefined, isForeman ? undefined : toolCallId)}
                                    onDismiss={toolCallId => {
                                        setDismissedCallId(toolCallId)
                                        void stopRun()
                                    }}
                                    shownError={shownError} pausedUntil={limitPaused ? limitResumesAt : null} errorActions={errorActions} phase={phase} newThreadPull={pullsNewThread ? newThread.progress : null} voiceDrafts={drafts} voiceDraftActions={voiceDraftActions}
                                />
                            )}
                        </TranscriptScrollView>
                        {liveScreen.floating && (
                            <FloatingScreen top={insets.top + (headerFold.folded ? FOLDED_HEADER_HEIGHT + spacing.xs : headerHeight + HEADER_FADE)} label={takeover ? t('openBrowser') : t('takeControl')} onTakeControl={takeControl}>
                                <ScreenMirror frames={screen.frames} />
                            </FloatingScreen>
                        )}
                        {cue === 'pill' && pending && (
                            <Animated.View key="pill" entering={RISE_IN} exiting={SINK_OUT} style={{ position: 'absolute', bottom: footerHeight + spacing.md, left: spacing.lg, right: spacing.lg, alignItems: 'center' }} pointerEvents="box-none">
                                <PendingHitlPill kind={pending.kind} input={pending.input} onJump={thread.jumpToBlock} />
                            </Animated.View>
                        )}
                        {cue === 'arrow' && !chat.error && chat.history === 'ready' && (
                            <Animated.View key="arrow" entering={RISE_IN} exiting={SINK_OUT} style={{ position: 'absolute', bottom: footerHeight + spacing.md, left: 0, right: 0, alignItems: 'center' }} pointerEvents="box-none">
                                <ScrollToEndButton onPress={thread.followEnd} />
                            </Animated.View>
                        )}

                        <ConversationFooter
                            onHeight={setFooterHeight} coworkerName={coworker.name} composerReplaced={composerReplaced} alert={alert} onAcknowledgeAlert={acknowledge} onRunHeldMessage={runHeld}
                            skillProposals={skillProposals} routineOffer={routineOffer} aboveComposer={aboveComposer} machineNotice={machine.notice} replies={draft || queued ? [] : replies} onPickReply={pickReply}
                            side={side} queue={queue} busy={chat.busy} stopping={stopping} onSendQueuedNow={sendQueuedNow}
                            queuedEdit={queuedEdit} editing={editing}
                            sessionId={chat.sessionId} mentionsShown={focused && chat.history === 'ready'}
                            composer={<Composer ref={composer} value={draft} onChangeText={setDraft} attachments={attachments} onAttachmentsChange={setAttachments} skills={skills} mentionAgents={mentionAgents} mentionComputers={mentionComputers} mentionPeople={mentionPeople} triggers={isForeman ? FOREMAN_MENTION_TRIGGERS : undefined} onSend={() => submit(draft)} onStop={stopRun} running={chat.busy} sending={uploading} placeholder={placeholder} model={model} onOpenModel={openModel} modelOf={{ agentId: coworker.id, name: coworker.name }} context={contextFigures && <ContextRing figures={contextFigures} />} canAttach={canAttach && !answersBlock} voice={voice} autoFocus={!initialSessionId} side={editing ? undefined : side} sendDisabled={machine.sendBlocked || awaitedApprover !== null} header={quote && !editing ? <QuoteBanner quote={quote} onShowSource={() => showQuoteSource(quote)} onRemove={() => setQuote(null)} /> : undefined} />}
                        />
                    </View>
                    {press.overlay}
                </Animated.View>
            </ReactionsProvider>
        </QuoteReplyContext>
        </ChatSubject>
    )
}
