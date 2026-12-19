import type { MessageQuote, PendingAlert } from '@rerun/contracts'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import Animated, { FadeInDown, FadeOutDown, SlideOutDown } from 'react-native-reanimated'

import type { SideQuestionController } from '@/chat/useSideQuestion'
import type { RoutineOffer } from '@/chat/useRoutineOffer'
import type { SkillProposals } from '@/chat/useSkillProposals'
import type { useQueuedMessage } from '@/chat/useQueuedMessage'
import { CHAT_COLUMN_MAX_WIDTH } from '@/components/layout/split'
import { spacing } from '@/theme/tokens'

import { RoutineOfferCard } from './cards/RoutineOfferCard'
import { PinnedSkillProposal } from './cards/SkillProposalRow'
import { EditingBanner } from './EditingBanner'
import { AlertWidget } from './hitl/AlertWidget'
import { MentionsReadOnScreen } from './MentionsReadOnScreen'
import { QueuedMessagePill } from './QueuedMessagePill'
import { QuoteBanner } from './QuoteReply'
import { SideQuestionCard, SideQuestionStrip } from './SideQuestionCard'
import { Suggestions } from './Suggestions'

type ConversationFooterProps = {
    onHeight: (height: number) => void
    coworkerName: string
    // A block answered in place of the composer hides it, and the quote and side-question strips with it.
    composerReplaced: boolean
    alert: PendingAlert | null
    onAcknowledgeAlert: (alert: PendingAlert) => Promise<void>
    skillProposals: Pick<SkillProposals, 'pinned' | 'pendingId' | 'decide'>
    routineOffer: RoutineOffer
    aboveComposer?: ReactNode
    machineNotice: ReactNode
    // Already empty while something is typed or queued.
    replies: string[]
    onPickReply: (reply: string) => void
    side: SideQuestionController
    queue: ReturnType<typeof useQueuedMessage>
    queued: boolean
    busy: boolean
    stopping: boolean
    onSendQueuedNow: (id: string) => void
    editing: boolean
    onCancelEdit: () => void
    quote: MessageQuote | null
    onShowQuoteSource: (quote: MessageQuote) => void
    onRemoveQuote: () => void
    sessionId: string | null
    mentionsShown: boolean
    composer: ReactNode
}

// Everything under the transcript: what waits on the person, what they are about to send, and the composer.
export function ConversationFooter({ onHeight, coworkerName, composerReplaced, alert, onAcknowledgeAlert, skillProposals, routineOffer, aboveComposer, machineNotice, replies, onPickReply, side, queue, queued, busy, stopping, onSendQueuedNow, editing, onCancelEdit, quote, onShowQuoteSource, onRemoveQuote, sessionId, mentionsShown, composer }: ConversationFooterProps) {
    return (
        <View onLayout={event => onHeight(event.nativeEvent.layout.height)} style={{ gap: spacing.md, width: '100%', maxWidth: CHAT_COLUMN_MAX_WIDTH, alignSelf: 'center', paddingTop: composerReplaced && !alert ? 0 : spacing.sm }}>
            {alert && (
                <Animated.View entering={FadeInDown.duration(280)} exiting={FadeOutDown.duration(280)} style={{ paddingHorizontal: spacing.md }}>
                    <AlertWidget message={alert.message} onAcknowledge={() => onAcknowledgeAlert(alert)} />
                </Animated.View>
            )}
            {routineOffer.shown && (
                <Animated.View entering={FadeInDown.duration(280)} exiting={FadeOutDown.duration(280)} style={{ paddingHorizontal: spacing.md }}>
                    <RoutineOfferCard coworkerName={coworkerName} shown={routineOffer.shown} onDecide={decision => void routineOffer.decide(decision)} />
                </Animated.View>
            )}
            {skillProposals.pinned.map(proposal => (
                <Animated.View key={proposal.id} entering={FadeInDown.duration(280)} exiting={FadeOutDown.duration(280)} style={{ paddingHorizontal: spacing.md }}>
                    <PinnedSkillProposal proposal={proposal} pending={skillProposals.pendingId === proposal.id} onDecide={skillProposals.decide} />
                </Animated.View>
            ))}
            {aboveComposer}
            {machineNotice}
            {replies.length > 0 && <Suggestions items={replies} onPick={onPickReply} />}
            {side.current && (
                <Animated.View entering={FadeInDown.duration(200)} exiting={FadeOutDown.duration(200)} style={{ paddingHorizontal: spacing.md }}>
                    <SideQuestionCard side={side.current} name={coworkerName} onClose={side.close} />
                </Animated.View>
            )}
            {queued && (
                <Animated.View entering={FadeInDown.duration(200)} exiting={FadeOutDown.duration(200)} style={{ paddingHorizontal: spacing.md }}>
                    <QueuedMessagePill items={queue.queue} busy={busy} pending={stopping} onSendNow={onSendQueuedNow} onRemove={queue.remove} onMove={queue.move} onClear={queue.clear} />
                </Animated.View>
            )}
            {/* The composer's glass goes blank under a parent below full opacity, and when it is laid while
                moving: it comes back in place once a block is answered, and only leaves with a slide. */}
            {editing && <EditingBanner onCancel={onCancelEdit} />}
            {quote && !editing && !composerReplaced && <QuoteBanner quote={quote} onShowSource={() => onShowQuoteSource(quote)} onRemove={onRemoveQuote} />}
            {side.mode && !composerReplaced && (
                <Animated.View entering={FadeInDown.duration(200)} exiting={FadeOutDown.duration(200)} style={{ paddingHorizontal: spacing.md }}>
                    <SideQuestionStrip name={coworkerName} onExit={side.exit} />
                </Animated.View>
            )}
            <MentionsReadOnScreen sessionId={sessionId} shown={mentionsShown} />
            {!composerReplaced && (
                <Animated.View exiting={SlideOutDown.duration(280)} style={{ paddingHorizontal: spacing.md }}>
                    {composer}
                </Animated.View>
            )}
        </View>
    )
}
