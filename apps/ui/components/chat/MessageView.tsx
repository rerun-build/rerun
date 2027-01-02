'use client'

import { Message, MessageAction, MessageActions, MessageContent } from '@/components/ai-elements/message'
import { openChatLinkInRerun } from '@/components/browser/chat-links'
import { Source, Sources, SourcesContent, SourcesTrigger } from '@/components/ai-elements/sources'
import { Suggestion, Suggestions } from '@/components/ai-elements/suggestion'
import { ApprovalBlock } from '@/components/chat/ApprovalBlock'
import { AgentInstallBlock } from '@/components/chat/AgentInstallBlock'
import { AgentWorkspaceMessage } from '@/components/chat/AgentWorkspaceMessage'
import type { ReadChatFile } from '@/components/chat/AttachmentLightbox'
import { CopyAction } from '@/components/chat/CopyAction'
import { MessageAttachments } from '@/components/chat/MessageAttachments'
import { FileCard, type FileAccess } from '@/components/chat/FileCard'
import { HitlReceipt } from '@/components/chat/HitlReceipt'
import { ScreenStep, screenStepSummary } from '@/components/chat/computer/ScreenStep'
import { pageStepItems } from '@/components/chat/computer/page-step-items'
import { NeedsAuthCard, NotificationCard, SetupCompleteCard } from '@/components/chat/SetupEventCards'
import { McpServerCard } from '@/components/chat/McpServerCard'
import { TableCard } from '@/components/chat/TableCard'
import { ShownTaskCard } from '@/components/teach/ShownTaskCard'
import { TaskConversationContext } from '@/components/teach/task-conversation'
import { TaskRunOutcome } from '@/components/teach/TaskRunOutcome'
import { OpenTableContext, TouchedTablesContext } from '@/components/chat/TableLinks'
import { useStableTableRefs } from '@/hooks/useTablesByTurn'
import { ComputerJobCard } from '@/components/chat/computer/ComputerJobCard'
import { CallEndBlock } from '@/components/chat/CallEndBlock'
import { MeetingCard } from '@/components/chat/meeting/MeetingCard'
import { MeetingNeedsMachineCard } from '@/components/chat/meeting/MeetingNeedsMachineCard'
import { JobEndBlock } from '@/components/chat/computer/JobEndBlock'
import { CompactionStep } from '@/components/chat/CompactionBlock'
import { ExpandableMessage } from '@/components/chat/ExpandableMessage'
import { MessageBubbles } from '@/components/chat/MessageBubbles'
import { MentionNotifiedLine } from '@/components/chat/MentionNotifiedLine'
import { MessageTimeTooltip } from '@/components/chat/MessageTimeTooltip'
import { PaidSourcesPill } from '@/components/chat/PaidSourcesPill'
import { USER_BUBBLE_INK, USER_BUBBLE_SHAPE } from '@/components/chat/bubble-styles'
import { ProviderSwitchDivider } from '@/components/chat/ProviderSwitchDivider'
import { RouteDivider } from '@/components/chat/RouteDivider'
import { ReasoningStep } from '@/components/chat/ReasoningBlock'
import { ScheduledRunBlock } from '@/components/chat/ScheduledRunBlock'
import { RoutineRunLabel } from '@/components/chat/routine-runs/RoutineRunLabel'
import { RoutineStatusLine } from '@/components/chat/routine-runs/RoutineStatusLine'
import { BrainChangeBlock } from '@/components/chat/BrainChangeBlock'
import { BrainProposalBlock } from '@/components/chat/BrainProposalBlock'
import { SkillProposalBlock } from '@/components/chat/SkillProposalBlock'
import { StepGroup, type StepGroupItem } from '@/components/chat/StepGroup'
import { SubRunBlock } from '@/components/chat/SubRunBlock'
import { ToolCallStep, toolStatusOf, type ToolState } from '@/components/chat/ToolCallBlock'
import { VoiceUserMessage } from '@/components/chat/VoiceUserMessage'
import { MessagesRunBlock } from '@/components/chat/MessagesRunBlock'
import { WebhookRunBlock } from '@/components/chat/WebhookRunBlock'
import { ConversationLinkCard } from '@/components/chat/ConversationLinkCard'
import { ForkedFromDivider } from '@/components/chat/fork/ForkedFromDivider'
import { ThreadNoteBlock } from '@/components/chat/ThreadNoteBlock'
import { RunOriginLink } from '@/components/chat/trigger-origin/RunOriginLink'
import { ServiceInstalledBlock } from '@/components/services/ServiceInstalledBlock'
import { PublishedChatCard } from '@/components/published/PublishedChatCard'
import { QuoteInBubble } from '@/components/chat/quote/QuoteCards'
import { QuotableBubble } from '@/components/chat/quote/QuotableBubble'
import { parseAttachments } from '@/lib/chat/attachments-marker'
import { hitlKindOf, parseHitlReply } from '@/lib/chat-hitl'
import type { HitlCallPart, ScreenSessionState } from '@/lib/chat/hitl-receipts'
import type { ComposerMention } from '@/lib/chat/composer-links'
import { parseInstallMessage } from '@/lib/chat/install-marker'
import { openCoworkerConversation } from '@/lib/notifications/open-conversation'
import type { RawUrlFor } from '@/lib/files/raw-url'
import { cancelSubRunAction } from '@/app/api/_actions/agent.actions'
import { isSubRunLive, pairSubRuns, SUB_RUN_TOOL_NAMES } from '@/lib/chat/sub-run-progress'
import type { EngineSkillProposal } from '@/lib/engine/types'
import { useToolDisplay } from '@/hooks/useToolDisplay'
import { parseTriggerPayload } from '@/lib/triggers/trigger-payload'
import { parseScheduledRun } from '@/lib/schedules/scheduled-run'
import { parseVoiceMessage } from '@/lib/voice/marker'
import { cn } from '@/lib/utils'
import { PROVIDER_SWITCH_PART, isReactionAlone, isUndrawnTool, ROUTE_PART, routeChoiceSchema, chatCardOf, connectCardOf, conversationLinksOf, eventCardOf, messageText, parseCallEnd, parseForkedFrom, parseJobEnd, parseMeetingWake, parseThreadNote, providerSwitchSchema, parseQuote, parseTriggeringMessage, publishCardOf, quickRepliesOf, quickReplyDraft, readCompactionData, shownTaskOf, skillProposalIdOf, startedComputerJobOf, startedMeetingOf, meetingNeedsMachineOf, pageStepLines, stoppedTaskOf, tableRefsOfParts, toolActivityOf, toolGestureOf, toolNameOf, type EventCard, type TableRef, type TableTarget, type MessageFeedbackRating, type PaidTurnSources } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import type { BuddyAct } from '@rerun/ui/iso-grid'
import { BrainIcon, FoldVerticalIcon, RefreshCcwIcon, ThumbsDownIcon, ThumbsUpIcon } from '@/lib/icons'
import { useTranslations } from 'next-intl'
import { Fragment, isValidElement, memo, useContext, useMemo, type ReactNode } from 'react'

type RenderStep =
    | ({ kind: 'group-item' } & StepGroupItem)
    | { kind: 'group-items'; items: StepGroupItem[]; notice?: { key: string; node: ReactNode } }
    | { kind: 'standalone'; key: string; node: ReactNode; trace?: boolean }
    | { kind: 'text'; key: string; node: ReactNode; markdown: string; streaming: boolean }
    | { kind: 'under-text'; key: string; node: ReactNode }
    | null

// One assistant turn as a caller's own layout receives it: the words, the traces of the work
// (tool rows, reasoning, sub-runs) and the blocks the agent shows (cards, notices).
type AssistantStep =
    | { kind: 'text'; key: string; node: ReactNode; markdown: string; streaming: boolean }
    | { kind: 'trace'; key: string; node: ReactNode }
    | { kind: 'block'; key: string; node: ReactNode }

type NormalizedSource = { url?: string; title?: string }

type MessagePartLike = { type: string; text?: string; [key: string]: unknown }

function messageSources(message: { parts: readonly MessagePartLike[] }): NormalizedSource[] {
    return message.parts
        .filter(p => p.type === 'source-url' || p.type === 'source-document')
        .map(p => {
            const sp = p as { url?: string; title?: string; filename?: string }
            return { url: sp.url, title: sp.title ?? sp.filename ?? sp.url }
        })
}

function EventCardBlock({ card, agentId }: { card: EventCard; agentId?: string }) {
    switch (card.kind) {
        case 'notification':
            return <NotificationCard message={card.message} />
        case 'setup':
            return <SetupCompleteCard agentId={agentId} summary={card.summary} schedules={card.schedules} triggers={card.triggers} />
        // A call that only joined the proposal already waiting shows nothing: that row is rendered
        // where it was raised. While the dock above the composer holds it the spot stays empty, and
        // the transcript takes the row back as a trace once the decision has landed.
        case 'brain-proposal':
            return <BrainProposalBlock title={card.title} mode={card.mode} />
        case 'brain-change':
            return <BrainChangeBlock change={card.change} />
    }
}

function FeedbackAction({ rating, current, onRate }: { rating: MessageFeedbackRating; current: MessageFeedbackRating | null; onRate: (rating: MessageFeedbackRating) => void }) {
    const t = useTranslations('chat.message')
    const pressed = current === rating
    const Glyph = rating === 'up' ? ThumbsUpIcon : ThumbsDownIcon
    return (
        <MessageAction tooltip={rating === 'up' ? t('goodResponse') : t('badResponse')} aria-pressed={pressed} className={cn(pressed ? 'bg-accent text-foreground' : 'text-muted-foreground')} onClick={() => onRate(rating)}>
            <Glyph className="size-3.5" />
        </MessageAction>
    )
}

export type MessageViewProps = {
    message: { id: string; role: UIMessage['role']; parts: readonly MessagePartLike[] }
    isActive?: boolean
    // The run that wrote the message is over: nothing it delegated can still be live.
    settled?: boolean
    // Only the thread's last assistant message draws the coworker beside its steps.
    carriesCoworker?: boolean
    // The line under the thread shows the coworker: its steps then leave it out.
    coworkerBelow?: boolean
    // What the coworker plays beside its steps once none runs: waiting on the person, done answering, at rest.
    restAct?: BuddyAct
    agentId?: string
    pendingHitlToolCallId?: string
    // The custom MCP server a pending sign-in card is about: its Connect lives on that card.
    pendingMcpSignIn?: string
    // On a user reply to a setup block: the call it answers, which fills in what the reply leaves out.
    hitlCall?: HitlCallPart
    // On a spend reply: what the run it started has billed so far, and whether it is still going.
    spentMicros?: number
    spendRunning?: boolean
    // On a yes to a window of a linked computer: where its session stands, and how to stop it.
    screenSession?: ScreenSessionState
    onStopScreen?: () => Promise<boolean>
    coworkerName?: string
    pendingAlertToolCallId?: string
    activeRunId?: string | null
    onStopTask?: (taskId: string) => void
    onSendMessage?: (opts: { text: string }) => unknown
    // Opens another thread of this coworker: the one a forked thread came from.
    onOpenThread?: (sessionId: string, title: string) => void
    // Where a quick reply that still needs a value from the user goes to be finished. Without it,
    // such a reply is not offered at all: sent as is, it would reach the coworker empty-handed.
    onDraftReply?: (text: string) => void
    // The agent's suggested replies only stand while this is the last word of a finished turn.
    showQuickReplies?: boolean
    onRegenerate?: (messageId: string) => void
    // Thumbs only show when this is passed, so read-only transcripts and the onboarding stay without them.
    onRateMessage?: (messageId: string, rating: MessageFeedbackRating, messageText: string) => void
    feedbackRating?: MessageFeedbackRating | null
    // Skill proposals live in their own table, keyed by the tool call that raised them: the tool
    // result is frozen at write time, and a widget has to survive a reload with a live status.
    skillProposals?: Map<string, EngineSkillProposal>
    decidingProposalId?: string | null
    onDecideProposal?: (proposalId: string, decision: 'accept' | 'dismiss') => void
    // The proposals the dock above the composer is holding: they are decided there, not here.
    pinnedProposalIds?: ReadonlySet<string>
    // Where attachments and recordings are read from when they are not a Box's. `agentId` says
    // which Box owns a file; these two say the bytes are reachable at all.
    rawUrlFor?: RawUrlFor
    readFile?: ReadChatFile
    sharedFiles?: FileAccess
    // Where a table card opens when its coworker is not on the board: the Chief of Staff's card.
    onOpenTable?: (target: TableTarget) => void
    // The tables its whole turn touched, from `tableRefsByTurn`: a reloaded turn holds its steps in other messages.
    turnTables?: TableRef[]
    // A caller's own rendering for a tool step, tried before everything below. `undefined` falls
    // through to the normal collapsed step, `null` hides it, a node replaces it. The foreman's
    // widgets come in through here, so this file keeps knowing nothing about them.
    renderToolPart?: (part: ToolPartLike) => ReactNode | null | undefined
    // The agent's guided install is still open, so its divider reads as started, not complete.
    installing?: boolean
    // The `@agent` and `/skill` the composer drew as tokens, drawn the same in the user's bubble.
    mentions?: ComposerMention[]
    // A caller's own arrangement of an assistant turn, in place of the stacked steps. Has to keep
    // its identity between renders, or the memo below stops holding.
    assistantLayout?: (steps: AssistantStep[]) => ReactNode
    // When the message was written, shown on hover of its bubble.
    createdAt?: string
    // The first message of the thread: a routine's own thread opens on its divider, a routine run
    // further down a conversation only gets its label (RER-1295).
    opensThread?: boolean
    // This message started the turn still running.
    turnRunning?: boolean
    // No answer follows this message: a routine run that failed or paused before writing shows only its own line.
    wroteNothing?: boolean
    // Where the paid data of the turn came from, on the turn's last assistant message only.
    paidSources?: PaidTurnSources
}

export type ToolPartLike = { toolName: string; toolCallId: string; state: string; input?: unknown; output?: unknown; errorText?: string }

// Wraps what `renderToolPart` returns for a tool that runs before the model writes about it: the
// call lands ahead of the text in the parts, yet it belongs under the text it illustrates.
export function UnderText({ children }: { children: ReactNode }) {
    return children
}

function MessageViewInner({ message, isActive = false, settled = false, carriesCoworker = false, coworkerBelow = false, restAct = 'rest', agentId, pendingHitlToolCallId, pendingMcpSignIn, hitlCall, spentMicros, spendRunning, screenSession, onStopScreen, coworkerName, pendingAlertToolCallId, activeRunId, onStopTask: stopTaskOverride, onSendMessage, onOpenThread, onDraftReply, showQuickReplies = false, onRegenerate, onRateMessage, feedbackRating = null, rawUrlFor, readFile, sharedFiles, onOpenTable, turnTables, skillProposals, decidingProposalId, onDecideProposal, pinnedProposalIds, renderToolPart, installing, mentions, assistantLayout, createdAt, paidSources, opensThread = false, turnRunning = false, wroteNothing = false }: MessageViewProps) {
    const t = useTranslations('chat')
    const tTools = useTranslations('tools')
    const toolDisplay = useToolDisplay(agentId)
    const taskConversation = useContext(TaskConversationContext)
    const ownTables = useMemo(() => (message.role === 'assistant' ? tableRefsOfParts(message.parts as Parameters<typeof tableRefsOfParts>[0]) : []), [message.role, message.parts])
    const touchedTables = useStableTableRefs(turnTables ?? ownTables)
    const sources = message.role === 'assistant' ? messageSources(message) : []
    const install = message.role === 'user' ? parseInstallMessage(messageText(message)) : null
    const hitlReply = message.role === 'user' && !install ? parseHitlReply(messageText(message)) : null
    const scheduledRun = message.role === 'user' && !install && !hitlReply ? parseScheduledRun(messageText(message)) : null
    const triggerPayload = message.role === 'user' && !install && !hitlReply && !scheduledRun ? parseTriggerPayload(messageText(message)) : null
    const jobEnd = message.role === 'user' && !install && !hitlReply && !scheduledRun && !triggerPayload ? parseJobEnd(messageText(message)) : null
    const callEnd = message.role === 'user' && !install && !hitlReply && !scheduledRun && !triggerPayload && !jobEnd ? parseCallEnd(messageText(message)) : null
    const forkedFrom = message.role === 'user' && !install && !hitlReply && !scheduledRun && !triggerPayload && !jobEnd && !callEnd ? parseForkedFrom(messageText(message)) : null
    // A video call woke the coworker: its card above already tells the call.
    const meetingWake = message.role === 'user' && !install && !hitlReply && !scheduledRun && !triggerPayload && !jobEnd && !callEnd && !forkedFrom ? parseMeetingWake(messageText(message)) : null
    const automated = !!scheduledRun || !!triggerPayload || !!jobEnd || !!callEnd
    if (meetingWake) return null
    const threadNote = message.role === 'user' ? parseThreadNote(messageText(message)) : null
    if (threadNote) return <ThreadNoteBlock agentId={agentId} coworkerName={coworkerName} note={threadNote} createdAt={createdAt} />
    // A reply opens on the passage it quotes; a voice message sent with files carries the attachments
    // marker after its voice marker.
    const spoken = message.role === 'user' && !install && !hitlReply && !automated
    const quoted = spoken ? parseQuote(messageText(message)) : null
    const body = quoted?.text ?? messageText(message)
    const attachments = spoken ? parseAttachments(body) : null
    const voice = spoken ? parseVoiceMessage(attachments?.text ?? body) : null
    const subRuns = pairSubRuns(message.parts, { settled })
    const quickReplies = showQuickReplies && onSendMessage ? quickRepliesOf(message).filter(reply => onDraftReply || quickReplyDraft(reply) === null) : []
    const onStopTask = stopTaskOverride ?? (activeRunId && agentId ? (taskId: string) => void cancelSubRunAction(agentId, activeRunId, taskId) : undefined)

    // Files sent without a word: the thumbnails are the whole message, an empty bubble under them would be noise.
    if (attachments && !attachments.text && !quoted) {
        return (
            <Message from={message.role}>
                <MessageAttachments agentId={agentId} paths={attachments.paths} rawUrlFor={rawUrlFor} readFile={readFile} />
            </Message>
        )
    }

    if (voice) return <VoiceUserMessage voice={voice} quote={quoted?.quote} agentId={agentId} rawUrlFor={rawUrlFor} readFile={readFile} attachmentPaths={attachments?.paths} createdAt={createdAt} />

    const renderAssistantSteps = (): AssistantStep[] => {
        const lastPart = message.parts.length - 1
        const firstText = message.parts.findIndex(part => part.type === 'text' && !!part.text)
        const withoutThoughts = !isActive && isReactionAlone(message.parts)
        const classify = (part: (typeof message.parts)[number], i: number): RenderStep => {
            const gkey = `${message.id}-${i}`
            if (part.type === 'text') {
                if (!part.text) return null
                const streaming = isActive && i === lastPart
                return { kind: 'text', key: gkey, markdown: part.text, streaming, node: <MessageBubbles agentId={agentId} isAnimating={streaming} createdAt={i === firstText ? createdAt : undefined}>{part.text}</MessageBubbles> }
            }
            if (part.type === 'reasoning') {
                if (withoutThoughts) return null
                const rp = part as { text: string }
                const streaming = isActive && i === lastPart
                if (!rp.text && !streaming) return null
                const node = <ReasoningStep text={rp.text} isStreaming={streaming} />
                return { kind: 'group-item', key: gkey, iconProps: { icon: BrainIcon }, node, status: streaming ? 'running' : 'done', runningLabel: t('steps.thinking'), act: 'thinking' }
            }
            if (part.type === 'data-delegate' || part.type === 'data-call-agent') {
                const orphan = subRuns.orphans.get((part as { id?: string }).id ?? '')
                if (!orphan) return null
                const toolName = SUB_RUN_TOOL_NAMES[orphan.kind]
                const live = orphan.tasks.some(isSubRunLive)
                const node = <SubRunBlock toolName={toolName} agentId={agentId} state={live ? 'input-available' : 'output-available'} progress={orphan} onStopTask={onStopTask} dense={!live} />
                // A live sub-run opens itself and carries each task's stop button, so it stays out of the folded steps.
                return live ? { kind: 'standalone', key: gkey, node, trace: true } : { kind: 'group-item', key: gkey, iconProps: toolDisplay(toolName).iconProps, node, status: 'done' }
            }
            if (part.type === ROUTE_PART) {
                const choice = routeChoiceSchema.safeParse((part as { data?: unknown }).data)
                return choice.success ? { kind: 'standalone', key: gkey, node: <RouteDivider choice={choice.data} /> } : null
            }
            if (part.type === PROVIDER_SWITCH_PART) {
                const change = providerSwitchSchema.safeParse((part as { data?: unknown }).data)
                return change.success ? { kind: 'standalone', key: gkey, node: <ProviderSwitchDivider change={change.data} /> } : null
            }
            if (part.type === 'data-compaction') {
                const data = readCompactionData((part as { data?: unknown }).data)
                if (!data) return null
                const key = (part as { id?: string }).id ?? gkey
                return { kind: 'group-item', key, iconProps: { icon: FoldVerticalIcon }, node: <CompactionStep data={data} />, status: data.status, runningLabel: t('steps.compacting'), act: 'thinking' }
            }
            if (part.type.startsWith('tool-') || part.type === 'dynamic-tool') {
                const toolPart = part as { toolCallId: string; state: string; toolName?: string; input?: unknown; inputText?: string; output?: unknown; errorText?: string; type: string; approval?: { id: string } }
                const toolName = toolNameOf(toolPart)
                const key = toolPart.toolCallId
                const custom = renderToolPart?.({ toolName, toolCallId: key, state: toolPart.state, input: toolPart.input, output: toolPart.output, errorText: toolPart.errorText })
                if (custom === null) return null
                if (isValidElement(custom) && custom.type === UnderText) return { kind: 'under-text', key, node: custom }
                if (custom !== undefined) return { kind: 'standalone', key, node: custom }
                // The quick replies are chips under the whole message, wherever the call sits among the parts, and a
                // reaction is a chip under the message it was set on.
                if (isUndrawnTool(toolName)) return null
                // A setup block still waiting is pinned above the composer, and once answered the
                // user's reply draws a receipt that says what was asked: the step adds nothing
                // either way. A failed call keeps its step, which is where the error shows.
                if (hitlKindOf(toolName) && (toolPart.toolCallId === pendingHitlToolCallId || toolPart.state === 'output-available')) return null
                // Same idea for the alert still pinned above the composer.
                if (toolPart.toolCallId === pendingAlertToolCallId) return null
                const event = eventCardOf(toolPart)
                if (event) return { kind: 'standalone', key, node: <EventCardBlock card={event} agentId={agentId} /> }
                const connect = connectCardOf(toolPart)
                if (connect?.kind === 'service-installed') return { kind: 'standalone', key, node: <ServiceInstalledBlock agentId={agentId} name={connect.name} toolNames={connect.toolNames} /> }
                if (connect?.kind === 'service-needs-auth') return { kind: 'standalone', key, node: <NeedsAuthCard agentId={agentId} slug={connect.slug} name={connect.name} /> }
                // A server registered outside the catalog: what the user sees in Apps, and the one
                // place a sign-in it still owes can be made.
                if (connect?.kind === 'mcp-server') return { kind: 'standalone', key, node: <McpServerCard agentId={agentId} {...connect.card} signInPending={connect.card.name === pendingMcpSignIn} /> }
                const published = publishCardOf(toolPart)
                if (published) return { kind: 'standalone', key, node: <PublishedChatCard agentId={agentId} card={published} /> }
                const links = conversationLinksOf(toolPart)
                if (links) return { kind: 'standalone', key, node: <ConversationLinkCard links={links} onOpen={link => (link.coworker ? openCoworkerConversation(link.coworker.agentId, link.id, link.title) : onOpenThread?.(link.id, link.title))} /> }
                const shownTask = taskConversation && shownTaskOf(toolPart)
                if (shownTask) return { kind: 'standalone', key, node: <ShownTaskCard conversation={taskConversation} slug={shownTask.slug} /> }
                const job = startedComputerJobOf(toolPart)
                if (job) return { kind: 'standalone', key, node: <ComputerJobCard {...job} /> }
                const meeting = startedMeetingOf(toolPart)
                if (meeting) return { kind: 'standalone', key, node: <MeetingCard started={meeting} /> }
                const needsMachine = meetingNeedsMachineOf(toolPart)
                if (needsMachine) return { kind: 'standalone', key, node: <MeetingNeedsMachineCard requiredSize={needsMachine.requiredSize} /> }
                // A card is the agent showing something to the user, so it replaces the
                // collapsed tool step entirely. A payload we cannot read falls back to it.
                const card = chatCardOf(toolPart)
                if (card?.kind === 'table') {
                    return { kind: 'standalone', key, node: <TableCard agentId={agentId} card={card.card} rawUrlFor={rawUrlFor} /> }
                }
                if (card?.kind === 'file') return { kind: 'standalone', key, node: <FileCard agentId={agentId} card={card.card} rawUrlFor={rawUrlFor} readFile={readFile} sharedFiles={sharedFiles} /> }
                if (toolName === 'skill_propose') {
                    const proposalId = skillProposalIdOf(toolPart.output)
                    if (!proposalId || pinnedProposalIds?.has(proposalId)) return null
                    const proposal = skillProposals?.get(proposalId)
                    if (!proposal) return null
                    return {
                        kind: 'standalone',
                        key,
                        node: <SkillProposalBlock agentId={agentId} proposal={proposal} pending={decidingProposalId === proposal.id} onDecide={onDecideProposal} />,
                    }
                }
                if (toolPart.state === 'approval-requested' && activeRunId && agentId) {
                    return { kind: 'standalone', key, node: <ApprovalBlock toolName={toolName} input={toolPart.input} runId={activeRunId} agentId={agentId} /> }
                }
                const state = toolPart.state as ToolState
                const progress = subRuns.byToolCallId.get(toolPart.toolCallId)
                const status = toolStatusOf(state)
                if (progress && status === 'running') {
                    return { kind: 'standalone', key, trace: true, node: <SubRunBlock toolName={toolName} agentId={agentId} state={state} output={toolPart.output} errorText={toolPart.errorText} progress={progress} onStopTask={onStopTask} /> }
                }
                // A step on a window of a linked computer: named after what it did there, or why it was refused.
                if (toolName === 'remote_screen' && !progress && status !== 'error') {
                    const running = status === 'running'
                    const summary = screenStepSummary(toolPart.input, toolPart.output, running)
                    return { kind: 'group-item', key, iconProps: summary.iconProps, node: <ScreenStep input={toolPart.input} output={toolPart.output} running={running} />, status: summary.status, runningLabel: toolActivityOf(toolName, toolPart.input, tTools) ?? t('activity.runningTool', { tool: toolName }), act: toolGestureOf(toolName, toolPart.input) }
                }
                const pageLines = progress || status === 'error' ? [] : pageStepLines(toolName, toolPart.input, toolPart.output)
                const stopped = taskConversation && status !== 'error' ? stoppedTaskOf(toolName, toolPart.input, toolPart.output) : null
                if (pageLines.length > 0 || stopped) {
                    const items = pageStepItems(pageLines, { key, runningLabel: toolActivityOf(toolName, toolPart.input, tTools), act: toolGestureOf(toolName, toolPart.input), t: tTools })
                    return { kind: 'group-items', items, ...(stopped && taskConversation ? { notice: { key: `${key}-stop`, node: <TaskRunOutcome conversation={taskConversation} {...stopped} /> } } : {}) }
                }
                const node = progress ? (
                    <SubRunBlock toolName={toolName} agentId={agentId} state={state} output={toolPart.output} errorText={toolPart.errorText} progress={progress} onStopTask={onStopTask} dense />
                ) : (
                    <ToolCallStep toolName={toolName} agentId={agentId} state={state} input={toolPart.input} inputText={toolPart.inputText} output={toolPart.output} errorText={toolPart.errorText} rawUrlFor={rawUrlFor} />
                )
                const display = toolDisplay(toolName, toolPart.input)
                return { kind: 'group-item', key, iconProps: display.iconProps, node, status, runningLabel: toolActivityOf(toolName, toolPart.input, tTools) ?? t('activity.runningTool', { tool: display.label }), act: toolGestureOf(toolName, toolPart.input) }
            }
            return null
        }

        const rendered: AssistantStep[] = []
        let run: StepGroupItem[] = []
        let heldUnderText: { key: string; node: ReactNode }[] = []
        const releaseUnderText = () => {
            for (const held of heldUnderText) rendered.push({ kind: 'block', key: held.key, node: held.node })
            heldUnderText = []
        }
        let lastGroupAt = -1
        let lastGroupItems: StepGroupItem[] = []
        const flush = () => {
            if (run.length > 0) {
                lastGroupAt = rendered.length
                lastGroupItems = run
                rendered.push({ kind: 'trace', key: `group-${run[0].key}`, node: <StepGroup items={run} /> })
            }
            run = []
        }
        message.parts.forEach((part, i) => {
            const step = classify(part, i)
            if (!step) return
            if (step.kind === 'group-item') run.push(step)
            else if (step.kind === 'group-items') {
                run.push(...step.items)
                if (!step.notice) return
                flush()
                rendered.push({ kind: 'block', ...step.notice })
            }
            else if (step.kind === 'under-text') heldUnderText.push({ key: step.key, node: step.node })
            else if (step.kind === 'text') {
                flush()
                rendered.push(step)
                releaseUnderText()
            } else {
                flush()
                rendered.push({ kind: step.trace ? 'trace' : 'block', key: step.key, node: step.node })
            }
        })
        flush()
        releaseUnderText()
        // The coworker stands once in the thread, beside the last steps it took, unless it is already
        // under the thread saying what it does.
        if (carriesCoworker && !coworkerBelow && lastGroupAt >= 0) rendered[lastGroupAt] = { ...rendered[lastGroupAt], node: <StepGroup items={lastGroupItems} agentId={agentId} act={restAct} /> }
        return rendered
    }

    const assistantSteps = message.role === 'assistant' ? renderAssistantSteps() : null
    const inkBubble = message.role === 'user'
    // The SDK pushes the assistant message before its first token, so its empty shell would
    // eat one of the conversation gaps and open a band above the loader.
    const showPaidSources = !!paidSources && !isActive
    if (assistantSteps && assistantSteps.length === 0 && sources.length === 0 && !showPaidSources) return null

    // Not the user speaking, so no bubble: a divider across the thread marks where the install, the
    // routine or the webhook began.
    if (install) return <AgentInstallBlock agentId={agentId} agentName={install.agentName} guide={install.guide} installing={installing} />
    if (scheduledRun) {
        const name = <RunOriginLink agentId={agentId} kind="routine" slug={scheduledRun.slug} name={scheduledRun.name} />
        if (opensThread) return <ScheduledRunBlock agentId={agentId} run={scheduledRun} name={name} />
        if (turnRunning) return <RoutineStatusLine name={name} status="running" />
        return wroteNothing ? null : <RoutineRunLabel name={name} at={createdAt} />
    }
    const triggeringMessage = triggerPayload && parseTriggeringMessage(triggerPayload)
    if (triggeringMessage) return <MessagesRunBlock message={triggeringMessage} />
    if (triggerPayload) return <WebhookRunBlock agentId={agentId} payload={triggerPayload} name={<RunOriginLink agentId={agentId} kind="webhook" slug={triggerPayload.slug} name={triggerPayload.slug} />} />
    if (jobEnd) return <JobEndBlock agentId={agentId} end={jobEnd} />
    if (callEnd) return <CallEndBlock agentId={agentId} end={callEnd} />
    if (forkedFrom) return <ForkedFromDivider threadTitle={forkedFrom.title} onOpen={onOpenThread && (() => onOpenThread(forkedFrom.sessionId, forkedFrom.title))} />

    // A setup block answered: what the user decided, not the reply written for the agent.
    if (hitlReply) return <HitlReceipt reply={hitlReply} call={hitlCall} spentMicros={spentMicros} spendRunning={spendRunning} screenSession={screenSession} onStopScreen={onStopScreen} coworkerName={coworkerName} agentId={agentId} rawUrlFor={rawUrlFor} readFile={readFile} onSendMessage={onSendMessage} />

    const userText = attachments ? attachments.text : body
    // The coworker at the head of the steps stands taller than its line: only the sides are clipped.
    const content = (
        <MessageTimeTooltip createdAt={inkBubble ? createdAt : undefined} side="left">
            <MessageContent className={cn(USER_BUBBLE_SHAPE, inkBubble && USER_BUBBLE_INK, assistantSteps && (assistantLayout ? 'overflow-visible' : 'overflow-x-clip overflow-y-visible'))} data-ink={inkBubble || undefined}>
                {assistantSteps ? (
                    assistantLayout ? assistantLayout(assistantSteps) : assistantSteps.map(step => <Fragment key={step.key}>{step.node}</Fragment>)
                ) : message.role === 'user' ? (
                    <>
                        {quoted && <QuoteInBubble quote={quoted.quote} />}
                        {userText && (
                            <div data-quote-text="user" data-chat-text className="min-w-0">
                                <ExpandableMessage agentId={agentId} mentions={mentions}>{userText}</ExpandableMessage>
                            </div>
                        )}
                    </>
                ) : (
                    <div data-chat-text className="min-w-0">
                        <AgentWorkspaceMessage agentId={agentId}>{messageText(message)}</AgentWorkspaceMessage>
                    </div>
                )}
            </MessageContent>
        </MessageTimeTooltip>
    )

    return (
        <OpenTableContext.Provider value={onOpenTable}>
        <TouchedTablesContext.Provider value={touchedTables}>
        <Message from={message.role} onClickCapture={openChatLinkInRerun}>
            {attachments && <MessageAttachments agentId={agentId} paths={attachments.paths} rawUrlFor={rawUrlFor} readFile={readFile} />}
            {inkBubble ? <QuotableBubble side="user">{content}</QuotableBubble> : content}
            {inkBubble && userText && mentions && <MentionNotifiedLine text={userText} mentions={mentions} />}
            {sources.length > 0 && (
                <Sources>
                    <SourcesTrigger count={sources.length} />
                    <SourcesContent>
                        {sources.map((s, i) => (
                            <Source key={`${message.id}-src-${i}`} href={s.url} title={s.title} />
                        ))}
                    </SourcesContent>
                </Sources>
            )}
            {showPaidSources && <PaidSourcesPill sources={paidSources} />}
            {quickReplies.length > 0 && (
                <Suggestions className="animate-in fade-in duration-300">
                    {quickReplies.map(reply => (
                        <Suggestion
                            key={reply}
                            suggestion={reply}
                            onClick={text => {
                                const draft = quickReplyDraft(text)
                                if (draft) onDraftReply?.(draft)
                                else onSendMessage?.({ text })
                            }}
                        />
                    ))}
                </Suggestions>
            )}
            {message.role === 'assistant' && !isActive && onRegenerate && messageText(message).length > 0 && (
                <MessageActions data-message-hover-actions="" className={cn('-mt-1 transition-opacity group-hover:opacity-100 group-[:not(:last-child)]:-mb-4', feedbackRating === null && 'opacity-0')}>
                    <CopyAction text={messageText(message)} />
                    <MessageAction tooltip={t('message.regenerate')} onClick={() => onRegenerate(message.id)}>
                        <RefreshCcwIcon className="size-3.5" />
                    </MessageAction>
                    {onRateMessage && (
                        <>
                            <FeedbackAction rating="up" current={feedbackRating} onRate={rating => onRateMessage(message.id, rating, messageText(message))} />
                            <FeedbackAction rating="down" current={feedbackRating} onRate={rating => onRateMessage(message.id, rating, messageText(message))} />
                        </>
                    )}
                </MessageActions>
            )}
        </Message>
        </TouchedTablesContext.Provider>
        </OpenTableContext.Provider>
    )
}

/**
 * Renders one conversation message: markdown text, reasoning, tool calls,
 * compaction, service UIs, and consecutive steps grouped into a StepGroup.
 * The single source of truth shared by the live chat and read-only transcripts
 * (e.g. scheduled-task run history). Interactive props are optional: omit them
 * to render a message read-only.
 *
 * Memoised: a conversation renders every message it holds, and the host re-renders on every
 * streamed chunk. Without this, one answer being written repaints the whole transcript, tool
 * blocks and all, at the rate the tokens land.
 */
export const MessageView = memo(MessageViewInner)
