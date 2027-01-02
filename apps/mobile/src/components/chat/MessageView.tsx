import { chatCardOf, connectCardOf, conversationLinksOf, eventCardOf, FOREMAN_AGENT_ID, hitlKindOf, isSubRunLive, pairSubRuns, parseForkedFrom, parseHitlReply, parseCallEnd, parseInstallMessage, parseJobEnd, parseMeetingWake, parseScheduledRun, parseThreadNote, parseTriggeringMessage, parseTriggerPayload, isReactionAlone, isUndrawnTool, ROUTE_PART, routeChoiceSchema, isToolPart, readCompactionData, messageText, skillProposalIdOf, startedComputerJobOf, startedMeetingOf, stoppedTaskOf, meetingNeedsMachineOf, pageStepLines, pageStepStatus, pageStepSymbolOf, SUB_RUN_TOOL_NAMES, toolActivityOf, toolGestureOf, toolLabelOf, toolNameOf, type CallEnd, type ConversationMessageMetadata, type ForkedFrom, type JobEnd, type MessageFeedbackRating, type PaidTurnSources, type PublishCard, type ThreadNote, type TriggeringMessage, type TriggerPayload } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { router } from 'expo-router'
import { memo } from 'react'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { ownedFileUrl, type FileOwner } from '@/api/files'
import type { SkillProposals } from '@/chat/useSkillProposals'
import { HealthSharedRow } from '@/components/health/HealthParts'
import type { ViewerItem } from '@/components/viewer/viewer-store'
import { noteRender } from '@/perf/renders'
import { spacing } from '@/theme/tokens'

import { AgentPickerCard, readAgentPicks } from './cards/AgentPickerCard'
import { ConnectCardView } from './cards/ConnectCards'
import { ConversationLinkCardView } from './cards/ConversationLinkCardView'
import { EventCardView } from './cards/EventCardView'
import { PublishedCardView } from './cards/PublishedCardView'
import { SkillProposalRow } from './cards/SkillProposalRow'
import { Sources, type Source } from './cards/Sources'
import { FileCardView } from './cards/FileCardView'
import { ComputerJobCardView } from './cards/ComputerJobCardView'
import { MeetingCardView, MeetingNeedsMachineView } from './cards/MeetingCardView'
import { TableCardView } from './cards/TableCardView'
import { ApprovalReceipt, CancelledReceipt, McpReceipt, QuestionReceipt, SecretReceipt, ServiceReceipt, SpendReceipt, TakeoverReceipt, FeatureRequestReceipt, ComputerLinkedReceipt } from './hitl/Receipts'
import { attachmentsOf, quoteOf, userTextOf, voiceOf } from './message-text'
import { MessagesRunBlock } from './origins/MessagesRunBlock'
import { CallEndDivider, ForkedFromDivider, InstallDivider, JobEndDivider, RouteDivider, ScheduledRunDivider, ScheduledRunLabel, ThreadNoteDivider, WebhookRunDivider } from './origins/RunOrigins'
import { ParagraphSelectable } from './Markdown'
import { AssistantMessage, UserBubble } from './Messages'
import { MessageTimeReveal, type MessageStamp } from './MessageTimeReveal'
import { MessageReactions } from './reactions/MessageReactions'
import type { MessageRect } from './reactions/MessagePressOverlay'
import { PaidSourcesPill } from './PaidSourcesPill'
import { CompactionStep, PageStep, ReasoningStep, StepGroup, TaskStopStep, toolStatusOf, ToolCallStep, type StepItem } from './steps/StepGroup'
import { SubRunBlock, subRunStatus } from './steps/SubRunBlock'
import { iconOfSymbol, toolIconOf } from './steps/toolSymbols'
import { VoiceUserMessage } from './VoiceUserMessage'

type ToolPart = { type: string; toolName?: string; toolCallId?: string; state?: string; errorText?: string; input?: unknown; inputText?: string; output?: unknown }

// The Foreman's shortcuts to a coworker: no question, nothing to answer, a chip under its text.
const FOREMAN_SHORTCUTS = new Set(['show_agents', 'open_connector_setup'])

// The quick replies are chips under the message, a reaction one under the message it was set on, never a
// step. A HITL call is answered through its block and its reply draws a receipt, so it only keeps its step
// when it failed, which is where the error shows.
function isStep(part: ToolPart): boolean {
    const name = toolNameOf(part)
    if (isUndrawnTool(name)) return false
    return !hitlKindOf(name) || part.state === 'output-error'
}

type Origin = { kind: 'install'; agentName: string; guide: string } | { kind: 'scheduled'; name: string; prompt: string } | { kind: 'webhook'; payload: TriggerPayload } | { kind: 'message'; message: TriggeringMessage } | { kind: 'jobEnd'; end: JobEnd } | { kind: 'callEnd'; end: CallEnd } | { kind: 'forkedFrom'; from: ForkedFrom } | { kind: 'threadNote'; note: ThreadNote }

// A first message no one typed. The hub lifts the install and the routine into metadata and keeps
// the bare guide or prompt as text; a message streamed before that still carries its raw marker.
function originOf(message: UIMessage): Origin | null {
    const metadata = message.metadata as ConversationMessageMetadata | undefined
    const text = messageText(message)
    if (metadata?.install) return { kind: 'install', agentName: metadata.install.agentName, guide: text }
    if (metadata?.scheduledRun) return { kind: 'scheduled', name: metadata.scheduledRun.name, prompt: text }
    const install = parseInstallMessage(text)
    if (install) return { kind: 'install', ...install }
    const scheduled = parseScheduledRun(text)
    if (scheduled) return { kind: 'scheduled', ...scheduled }
    const payload = parseTriggerPayload(text)
    const triggeringMessage = payload && parseTriggeringMessage(payload)
    if (triggeringMessage) return { kind: 'message', message: triggeringMessage }
    if (payload) return { kind: 'webhook', payload }
    const end = parseJobEnd(text)
    if (end) return { kind: 'jobEnd', end }
    const callEnd = parseCallEnd(text)
    if (callEnd) return { kind: 'callEnd', end: callEnd }
    const forkedFrom = parseForkedFrom(text)
    if (forkedFrom) return { kind: 'forkedFrom', from: forkedFrom }
    const note = parseThreadNote(text)
    return note ? { kind: 'threadNote', note } : null
}

type MessageViewProps = {
    message: UIMessage
    isLastAssistant: boolean
    // The message of the turn the coworker stands in, beside its last steps: the last one unless told.
    carriesCoworker?: boolean
    // The line under the thread shows the coworker: its steps then leave it out.
    coworkerBelow?: boolean
    // A question of the coworker is waiting for the person.
    awaitsReply?: boolean
    running: boolean
    // The run that wrote the message is over: nothing it delegated can still be live.
    settled?: boolean
    // The coworker whose files a card points at. None in the Chief of Staff's thread: its cards read its
    // own files, under the `foreman` id the hub resolves like a coworker's.
    agentId: string | null
    // Where the conversation's uploads sit, a voice message's recording among them.
    fileOwner: FileOwner | null
    coworkerName: string
    // The name of each connection, which names the one a route took.
    connectionNames?: ReadonlyMap<string, string>
    modelNames?: ReadonlyMap<string, string>
    // A call drawn elsewhere for now, like the notification pinned until read.
    hiddenCallId: string | null
    // The conversation's skill proposals, which a `skill_propose` call points at.
    skillProposals?: SkillProposals
    // Stops one task of a delegation while its run goes on.
    onStopTask?: (taskId: string) => void
    // Sends the last turn again, as the web's Regenerate.
    onRegenerate?: () => void
    // The person's thumb on this answer, and how to change it; no thumbs without `onRate`.
    rating?: MessageFeedbackRating | null
    onRate?: (messageId: string, rating: MessageFeedbackRating, text: string) => void
    // When the message was sent, brought up under a bubble on a tap. Origins and receipts carry none.
    stamp?: MessageStamp
    // The data the turn bought, given only to the turn's last assistant message.
    paidSources?: PaidTurnSources
    // The links published in this turn that are drawn under this message's text (publishCardsByMessage).
    publishedCards?: PublishCard[]
    // A long press on what the person wrote or what the coworker answered: edit, copy, delete…
    onActions?: (message: UIMessage, rect: MessageRect) => void
    // Opens another thread of this coworker: the one a forked thread came from.
    onOpenThread?: (sessionId: string) => void
    // The first message of the thread: a routine's own thread opens on its divider, a routine run
    // further down a conversation only gets its label.
    opensThread?: boolean
    // No answer follows this message: a routine run that failed or paused before writing shows only its own line.
    wroteNothing?: boolean
}

type Block = { key: string; node: React.ReactNode }

const slugsOf = (cards: PublishCard[] | undefined) => cards?.map(card => card.slug).join(' ') ?? ''

// Drawn again only when what it shows changed: a stamp's `onToggle` only ever reaches its own message,
// so a new one from the same time and the same state draws nothing new.
export const MessageView = memo(MessageViewBody, (previous, next) => {
    const keys = new Set([...Object.keys(previous), ...Object.keys(next)] as (keyof MessageViewProps)[])
    for (const key of keys) {
        if (key === 'stamp') {
            if (previous.stamp?.createdAt !== next.stamp?.createdAt || previous.stamp?.shown !== next.stamp?.shown) return false
        } else if (key === 'publishedCards') {
            if (slugsOf(previous.publishedCards) !== slugsOf(next.publishedCards)) return false
        } else if (previous[key] !== next[key]) return false
    }
    return true
})

function MessageViewBody(props: MessageViewProps) {
    const body = (
        <>
            <MessageViewContent {...props} />
            <MessageReactions message={props.message} />
        </>
    )
    return props.onActions ? <ParagraphSelectable value={false}>{body}</ParagraphSelectable> : body
}

function MessageViewContent({ message, isLastAssistant, carriesCoworker = isLastAssistant, coworkerBelow = false, awaitsReply = false, running, settled = false, agentId, fileOwner, coworkerName, connectionNames, modelNames, hiddenCallId, skillProposals, onStopTask, onRegenerate, rating = null, onRate, stamp: timeStamp, paidSources, publishedCards, onActions, onOpenThread, opensThread = false, wroteNothing = false }: MessageViewProps) {
    noteRender('MessageView')
    const stamp = timeStamp && onActions ? { ...timeStamp, onLongPress: (rect: MessageRect) => onActions(message, rect) } : timeStamp
    const t = useTranslations('mobileChat.messages')
    const tTools = useTranslations('tools')
    if (message.role === 'user') {
        const origin = originOf(message)
        if (origin?.kind === 'install') return <InstallDivider agentName={origin.agentName} guide={origin.guide} installing={running} owner={fileOwner} />
        if (origin?.kind === 'scheduled') {
            if (opensThread) return <ScheduledRunDivider run={origin} owner={fileOwner} />
            return wroteNothing && !running ? null : <ScheduledRunLabel run={origin} owner={fileOwner} at={timeStamp?.createdAt} running={running} />
        }
        if (origin?.kind === 'message') return <MessagesRunBlock message={origin.message} />
        if (origin?.kind === 'webhook') return <WebhookRunDivider payload={origin.payload} owner={fileOwner} />
        if (origin?.kind === 'jobEnd') return <JobEndDivider end={origin.end} owner={fileOwner} />
        if (origin?.kind === 'callEnd') return <CallEndDivider end={origin.end} owner={fileOwner} />
        if (origin?.kind === 'forkedFrom') return <ForkedFromDivider from={origin.from} onOpen={onOpenThread} />
        // Written by the coworker from another conversation: on its side of the thread, never the person's.
        if (origin?.kind === 'threadNote')
            return (
                <View style={{ gap: spacing.sm }}>
                    <ThreadNoteDivider agentId={agentId ?? FOREMAN_AGENT_ID} coworkerName={coworkerName} />
                    <AssistantMessage text={origin.note.text} showActions={false} owner={fileOwner} messageId={message.id} />
                </View>
            )
        // A video call woke the coworker: its card already tells the call.
        if (parseMeetingWake(messageText(message))) return null
        const text = userTextOf(message)
        const reply = parseHitlReply(text)
        if (reply?.kind === 'question') return <QuestionReceipt answers={reply.answers} />
        if (reply?.kind === 'approval') return <ApprovalReceipt decisions={reply.decisions} />
        if (reply?.kind === 'service') return <ServiceReceipt entries={reply.entries} />
        if (reply?.kind === 'secret') return <SecretReceipt entries={reply.entries} inVault={reply.inVault} />
        if (reply?.kind === 'mcp') return <McpReceipt name={reply.name} />
        if (reply?.kind === 'takeover') return <TakeoverReceipt url={reply.url} />
        if (reply?.kind === 'spend') return <SpendReceipt decision={reply} />
        if (reply?.kind === 'feature') return <FeatureRequestReceipt request={reply.request} />
        if (reply?.kind === 'computerLink') return <ComputerLinkedReceipt handle={reply.handle} />
        if (reply?.kind === 'health') return <HealthSharedRow coworkerName={coworkerName} source={reply.source} kinds={reply.kinds} />
        if (reply?.kind === 'cancelled') return <CancelledReceipt of={reply.of} />
        // The files of a message just sent are still on the phone; once read back, the ones it
        // carried are on the Box, behind the hub.
        const local = message.parts.flatMap(part => (part.type === 'file' ? [{ url: part.url, name: part.filename ?? t('photo'), image: part.mediaType.startsWith('image/') }] : []))
        const stored = fileOwner ? attachmentsOf(message).map(({ name, path }) => ({ url: ownedFileUrl(fileOwner, path), name })) : []
        const media: ViewerItem[] = local.length > 0 ? local : stored
        const voice = voiceOf(message)
        const quote = quoteOf(message)
        if (voice) return <VoiceUserMessage voice={voice} owner={fileOwner} media={media.length ? media : undefined} stamp={stamp} messageId={message.id} quote={quote} rises={running} />
        if (!text && media.length === 0 && !quote) return null
        return <UserBubble text={text} media={media.length ? media : undefined} owner={fileOwner} stamp={stamp} messageId={message.id} quote={quote} rises={running} />
    }

    const blocks: Block[] = []
    let buffer = ''
    let steps: StepItem[] = []
    // A shortcut the Foreman draws before it writes about it, shown under that text as on the web.
    let underText: Block[] = []
    const lastPart = message.parts.length - 1
    const withoutThoughts = !(isLastAssistant && running) && isReactionAlone(message.parts)
    const subRuns = pairSubRuns(message.parts as { type: string; id?: string; toolCallId?: string; toolName?: string; data?: unknown }[], { settled })
    const flushText = (key: string) => {
        if (!buffer.trim()) return
        blocks.push({ key, node: <AssistantMessage text={buffer} showActions={false} owner={fileOwner} messageId={message.id} /> })
        buffer = ''
        blocks.push(...underText)
        underText = []
    }
    let lastGroupAt = -1
    let lastGroupItems: StepItem[] = []
    const flushSteps = () => {
        if (steps.length > 0) {
            lastGroupAt = blocks.length
            lastGroupItems = steps
            blocks.push({ key: `g${steps[0].key}`, node: <StepGroup items={steps} agentId={null} /> })
        }
        steps = []
    }
    const addStep = (step: StepItem, index: number) => {
        flushText(`t${index}`)
        steps.push(step)
    }
    const addBlock = (block: Block, index: number) => {
        flushText(`t${index}`)
        flushSteps()
        blocks.push(block)
    }
    message.parts.forEach((part, index) => {
        if (part.type === 'text') {
            flushSteps()
            buffer += (part as { text: string }).text
            return
        }
        if (part.type === 'reasoning') {
            if (withoutThoughts) return
            const text = (part as { text: string }).text.trim()
            const streaming = isLastAssistant && running && index === lastPart
            if (!text && !streaming) return
            addStep({ key: `r${index}`, symbol: 'brain', status: streaming ? 'running' : 'done', runningLabel: t('thinking'), act: 'thinking', node: <ReasoningStep text={text} streaming={streaming} /> }, index)
            return
        }
        if (part.type === 'data-delegate' || part.type === 'data-call-agent') {
            const orphan = subRuns.orphans.get((part as { id?: string }).id ?? '')
            if (!orphan) return
            const toolName = SUB_RUN_TOOL_NAMES[orphan.kind]
            const live = orphan.tasks.some(isSubRunLive)
            const node = <SubRunBlock toolName={toolName} state={live ? 'input-available' : 'output-available'} progress={orphan} onStopTask={onStopTask} />
            if (live) addBlock({ key: `d${index}`, node }, index)
            else addStep({ key: `d${index}`, symbol: toolIconOf(toolName), status: 'done', node }, index)
            return
        }
        if (part.type === ROUTE_PART) {
            const choice = routeChoiceSchema.safeParse((part as { data?: unknown }).data)
            if (choice.success) addBlock({ key: `rt${index}`, node: <RouteDivider choice={choice.data} connectionNames={connectionNames} modelNames={modelNames} /> }, index)
            return
        }
        if (part.type === 'data-compaction') {
            const data = readCompactionData((part as { data?: unknown }).data)
            if (!data) return
            addStep({ key: `k${index}`, symbol: 'minimize', status: data.status, runningLabel: t('compacting'), act: 'thinking', node: <CompactionStep data={data} /> }, index)
            return
        }
        if (!isToolPart(part)) return
        if (part.toolCallId === hiddenCallId && hiddenCallId) return
        const toolName = toolNameOf(part)
        // As on the web, the row follows the proposal it raised and stays out while the dock holds it.
        if (toolName === 'skill_propose') {
            const proposalId = skillProposalIdOf(part.output)
            const proposal = proposalId && !skillProposals?.pinnedIds.has(proposalId) ? skillProposals?.proposals.get(proposalId) : undefined
            if (proposal && skillProposals) addBlock({ key: `k${index}`, node: <SkillProposalRow proposal={proposal} pending={skillProposals.pendingId === proposal.id} onDecide={skillProposals.decide} /> }, index)
            return
        }
        const meeting = startedMeetingOf(part)
        if (meeting) {
            addBlock({ key: `m${index}`, node: <MeetingCardView started={meeting} /> }, index)
            return
        }
        const job = startedComputerJobOf(part)
        if (job) {
            addBlock({ key: `j${index}`, node: <ComputerJobCardView started={job} /> }, index)
            return
        }
        const needsMachine = meetingNeedsMachineOf(part)
        if (needsMachine) {
            addBlock({ key: `m${index}`, node: <MeetingNeedsMachineView requiredSize={needsMachine.requiredSize} /> }, index)
            return
        }
        const links = conversationLinksOf(part)
        if (links) {
            addBlock({ key: `l${index}`, node: <ConversationLinkCardView links={links} onOpen={link => (link.coworker ? router.push({ pathname: '/chat/[id]', params: { id: link.id, to: link.coworker.agentId } }) : onOpenThread?.(link.id))} /> }, index)
            return
        }
        const event = eventCardOf(part)
        if (event) {
            addBlock({ key: `e${index}`, node: <EventCardView card={event} coworkerName={coworkerName} /> }, index)
            return
        }
        const connect = agentId ? connectCardOf(part) : null
        if (connect && agentId) {
            addBlock({ key: `n${index}`, node: <ConnectCardView card={connect} agentId={agentId} /> }, index)
            return
        }
        const card = chatCardOf(part)
        if (card) {
            const filesOf = agentId ?? FOREMAN_AGENT_ID
            addBlock({ key: `c${index}`, node: card.kind === 'table' ? <TableCardView card={card.card} agentId={filesOf} /> : <FileCardView card={card.card} agentId={filesOf} /> }, index)
            return
        }
        if (!agentId && FOREMAN_SHORTCUTS.has(toolName) && part.state !== 'output-error') {
            underText.push({ key: `p${index}`, node: <AgentPickerCard picks={readAgentPicks(toolName, part.input)} /> })
            return
        }
        if (!isStep(part)) return
        const progress = part.toolCallId ? subRuns.byToolCallId.get(part.toolCallId) : undefined
        if (progress) {
            const status = subRunStatus(progress, part.state)
            const node = <SubRunBlock toolName={toolName} state={part.state} errorText={part.errorText} progress={progress} onStopTask={onStopTask} />
            if (status === 'running') addBlock({ key: part.toolCallId ?? `s${index}`, node }, index)
            else addStep({ key: part.toolCallId ?? `s${index}`, symbol: toolIconOf(toolName), status, node }, index)
            return
        }
        const pageLines = toolStatusOf(part.state) === 'error' ? [] : pageStepLines(toolName, part.input, part.output)
        const stopped = toolStatusOf(part.state) === 'error' ? null : stoppedTaskOf(toolName, part.input, part.output)
        const unexplained = stopped && !pageLines.some(line => line.status === 'failed') ? stopped.result : null
        if (pageLines.length > 0 || unexplained) {
            const shared = { runningLabel: toolActivityOf(toolName, part.input, tTools), act: toolGestureOf(toolName, part.input) }
            pageLines.forEach((line, at) => addStep({ ...shared, key: `${part.toolCallId ?? `s${index}`}-${at}`, symbol: iconOfSymbol(pageStepSymbolOf(line)), status: pageStepStatus(line), node: <PageStep line={line} /> }, index))
            if (unexplained) addStep({ ...shared, key: `${part.toolCallId ?? `s${index}`}-stop`, symbol: toolIconOf(toolName), status: 'error', node: <TaskStopStep result={unexplained} /> }, index)
            return
        }
        addStep({ key: part.toolCallId ?? `s${index}`, symbol: toolIconOf(toolName), status: toolStatusOf(part.state), runningLabel: toolActivityOf(toolName, part.input, tTools) ?? t('runningTool', { tool: toolLabelOf(toolName, part.input, tTools) }), act: toolGestureOf(toolName, part.input), node: <ToolCallStep toolName={toolName} state={part.state} input={part.input} inputText={part.inputText} output={part.output} errorText={part.errorText} owner={fileOwner} agentId={agentId ?? FOREMAN_AGENT_ID} /> }, index)
    })
    flushSteps()
    // The coworker stands once in the thread, beside the last steps it took, unless it is already under
    // the thread saying what it does.
    if (carriesCoworker && !coworkerBelow && lastGroupAt >= 0) blocks[lastGroupAt] = { ...blocks[lastGroupAt], node: <StepGroup items={lastGroupItems} agentId={agentId} act={awaitsReply ? 'waiting' : 'rest'} /> }
    const closing = buffer
    buffer = ''
    const held = underText
    const sources = message.parts.filter(part => part.type === 'source-url').map(part => ({ url: (part as Source).url, title: (part as Source).title }))

    const answer = messageText(message)
    const actions = { onRegenerate, rating, onRate: onRate ? (vote: MessageFeedbackRating) => onRate(message.id, vote, answer) : undefined }
    if (closing.trim().length > 0) blocks.push({ key: 'closing', node: <AssistantMessage text={closing} showActions={isLastAssistant && !running} streaming={isLastAssistant && running} owner={fileOwner} actions={actions} messageId={message.id} /> })
    blocks.push(...held)
    for (const card of publishedCards ?? []) blocks.push({ key: `u${card.slug}`, node: <PublishedCardView card={card} coworkerName={coworkerName} /> })
    if (sources.length > 0) blocks.push({ key: 'sources', node: <Sources sources={sources} /> })
    if (paidSources && !(isLastAssistant && running)) blocks.push({ key: 'paid-sources', node: <PaidSourcesPill turn={paidSources} /> })
    if (blocks.length === 0) return null

    return (
        <MessageTimeReveal stamp={answer.length > 0 ? stamp : timeStamp} side="left">
            <View style={{ gap: spacing.md }}>
                {blocks.map(block => (
                    <View key={block.key}>{block.node}</View>
                ))}
            </View>
        </MessageTimeReveal>
    )
}
