import { FOREMAN_AGENT_ID, conversationLinksOf, coworkerMessageIndex, placeRoutineRuns, publishCardsByMessage, type AuthorProfile, type ConversationRoutine, type MessageFeedbackRating, type PaidTurnSources, type ThreadActivity } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { Fragment, memo, useMemo, type ReactNode, type RefObject } from 'react'
import { View, type ViewInstance } from 'react-native'

import type { FileOwner } from '@/api/files'
import { useMessageTimes } from '@/chat/useMessageTimes'
import type { SkillProposals } from '@/chat/useSkillProposals'

import { MessageView } from './MessageView'
import { PausedRoutineLine, RoutineRunLines } from './origins/RoutineRunLines'
import { StartedByBanner, type StartedBy } from './origins/StartedByBanner'
import type { ThreadItem } from './threads/general-threads'
import type { ThreadCoworker } from './threads/LiveThread'
import { ThreadBranch } from './threads/ThreadBranch'
import { TimedTurns } from './TimedTurns'
import type { MessageRect } from './reactions/MessagePressOverlay'

type TranscriptProps = {
    messages: UIMessage[]
    // The stretch drawn, [from, to) in `messages`: the whole thread is laid out, this part is drawn.
    from: number
    to: number
    busy: boolean
    // The line under the thread shows the coworker at work.
    coworkerBelow: boolean
    // A question of the coworker is waiting for the person.
    awaitsReply: boolean
    // The coworker whose files and cards the messages point at; null for the Foreman.
    agentId: string | null
    coworkerName: string
    // The name of each connection, which names the one a route took.
    connectionNames?: ReadonlyMap<string, string>
    modelNames?: ReadonlyMap<string, string>
    fileOwner: FileOwner | null
    hiddenCallId: string | null
    skillProposals?: SkillProposals
    onStopTask: (taskId: string) => void
    // Left out while a block waits on an answer.
    onRegenerate?: () => void
    ratingOf: (messageId: string) => MessageFeedbackRating | null
    onRate?: (messageId: string, rating: MessageFeedbackRating, text: string) => void
    paidSourcesByTurn: Map<string, PaidTurnSources>
    authorOf: (authorId: string) => AuthorProfile | null | undefined
    startedBy: StartedBy | null
    // General only: the threads hung under the message each one was opened after.
    threadRows: { leading: ThreadItem[]; after: Map<number, ThreadItem[]> }
    // What the coworker is doing in the running ones, by thread id.
    threadActivities?: ReadonlyMap<string, ThreadActivity>
    onOpenThread: (sessionId: string) => void
    // The long press of a message: Copy, Fork and Delete alone in the Chief of Staff's conversations.
    onMessageActions?: (message: UIMessage, rect: MessageRect) => void
    // The message a mention opened the conversation on, held by `focusRef` for the pane to scroll to.
    focusMessageId?: string
    focusRef?: RefObject<ViewInstance | null>
    // The routines that carry on this conversation: their quiet and failed runs fold between the messages.
    routineRuns?: ConversationRoutine[]
    // Older turns of the conversation are left to read above the first message held.
    olderLeft?: boolean
}

// The messages of a conversation, drawn apart from what changes around them: typing in the composer,
// scrolling or a block coming up redraws none of them, and a streamed reply redraws its own message alone.
export const Transcript = memo(function Transcript({ messages, from, to, busy, coworkerBelow, awaitsReply, agentId, coworkerName, connectionNames, modelNames, fileOwner, hiddenCallId, skillProposals, onStopTask, onRegenerate, ratingOf, onRate, paidSourcesByTurn, authorOf, startedBy, threadRows, threadActivities, onOpenThread, onMessageActions, focusMessageId, focusRef, routineRuns, olderLeft = false }: TranscriptProps) {
    const lastAssistant = messages.findLastIndex(message => message.role === 'assistant')
    const coworkerAt = useMemo(() => coworkerMessageIndex(messages, part => !!conversationLinksOf(part)), [messages])
    // A run touches the turn it answers and the answer before it, whose buttons wait for it to end.
    const turnStart = messages.findLastIndex(message => message.role === 'user')
    const publishedCards = useMemo(() => publishCardsByMessage(messages), [messages])
    const times = useMessageTimes(messages)
    const runLines = useMemo(() => (routineRuns?.length ? placeRoutineRuns(times, routineRuns) : null), [times, routineRuns])
    const reachesEnd = to >= messages.length
    const coworker: ThreadCoworker = agentId ? { id: agentId, kind: 'coworker' } : { id: FOREMAN_AGENT_ID, kind: 'foreman' }
    const branches = (rows: ThreadItem[] | undefined) => rows?.map(thread => <ThreadBranch key={thread.id} thread={thread} coworker={coworker} activity={threadActivities?.get(thread.id)} onOpen={onOpenThread} />)
    return (
        <>
            {from === 0 && !olderLeft && startedBy && <StartedByBanner startedBy={startedBy} />}
            {from === 0 && branches(threadRows.leading)}
            {from === 0 && !olderLeft && <RoutineRunLines lines={runLines?.get(-1)} />}
            <TimedTurns
                messages={messages}
                from={from}
                to={to}
                authorOf={authorOf}
                renderMessage={(message, index, stamp) => (
                    <Fragment key={message.id}>
                        <FocusTarget focused={message.id === focusMessageId} focusRef={focusRef}>
                            <MessageView opensThread={index === 0 && !olderLeft} wroteNothing={messages[index + 1]?.role !== 'assistant'} message={message} isLastAssistant={index === lastAssistant} carriesCoworker={index === coworkerAt} coworkerBelow={index === coworkerAt && coworkerBelow} awaitsReply={index === coworkerAt && awaitsReply} running={busy && (index >= turnStart || index === lastAssistant)} settled={!busy || index < turnStart} agentId={agentId} fileOwner={fileOwner} coworkerName={coworkerName} connectionNames={connectionNames} modelNames={modelNames} hiddenCallId={hiddenCallId} skillProposals={skillProposals} onStopTask={onStopTask} onRegenerate={index === lastAssistant ? onRegenerate : undefined} rating={ratingOf(message.id)} onRate={onRate} stamp={stamp} paidSources={paidSourcesByTurn.get(message.id)} publishedCards={publishedCards.get(message.id)} onActions={onMessageActions} onOpenThread={onOpenThread} />
                        </FocusTarget>
                        {branches(threadRows.after.get(index))}
                        <RoutineRunLines lines={runLines?.get(index)} />
                    </Fragment>
                )}
            />
            {reachesEnd && routineRuns?.filter(routine => !routine.enabled).map(routine => <PausedRoutineLine key={routine.slug} name={routine.name} />)}
        </>
    )
})

function FocusTarget({ focused, focusRef, children }: { focused: boolean; focusRef?: RefObject<ViewInstance | null>; children: ReactNode }) {
    if (!focused || !focusRef) return children
    return (
        <View ref={focusRef} collapsable={false}>
            {children}
        </View>
    )
}
