import type { PendingAlert } from '@rerun/contracts'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import Animated, { SlideOutDown } from 'react-native-reanimated'

import type { SideQuestionController } from '@/chat/useSideQuestion'
import type { RoutineOffer } from '@/chat/useRoutineOffer'
import type { SkillProposals } from '@/chat/useSkillProposals'
import type { useQueuedEdit } from '@/chat/useQueuedEdit'
import type { useQueuedMessage } from '@/chat/useQueuedMessage'
import { CHAT_COLUMN_MAX_WIDTH } from '@/components/layout/split'
import { MOTION, RISE_IN_BLOCK, SINK_OUT_BLOCK } from '@/theme/motion'
import { spacing } from '@/theme/tokens'

import { RoutineOfferCard } from './cards/RoutineOfferCard'
import { PinnedSkillProposal } from './cards/SkillProposalRow'
import { EditingBanner } from './EditingBanner'
import { AlertWidget } from './hitl/AlertWidget'
import { MentionsReadOnScreen } from './MentionsReadOnScreen'
import { QueuedMessagePill } from './QueuedMessagePill'
import { SideQuestionCard, SideQuestionStrip } from './SideQuestionCard'
import { Suggestions } from './Suggestions'

type ConversationFooterProps = {
    onHeight: (height: number) => void
    coworkerName: string
    // A block answered in place of the composer hides it, and the side-question strip with it.
    composerReplaced: boolean
    alert: PendingAlert | null
    onAcknowledgeAlert: (alert: PendingAlert) => Promise<void>
    onRunHeldMessage: (alert: PendingAlert) => Promise<void>
    skillProposals: Pick<SkillProposals, 'pinned' | 'pendingId' | 'decide'>
    routineOffer: RoutineOffer
    aboveComposer?: ReactNode
    machineNotice: ReactNode
    // Already empty while something is typed or queued.
    replies: string[]
    onPickReply: (reply: string) => void
    side: SideQuestionController
    queue: ReturnType<typeof useQueuedMessage>
    busy: boolean
    stopping: boolean
    onSendQueuedNow: (id: string) => void
    queuedEdit: Pick<ReturnType<typeof useQueuedEdit>, 'editingId' | 'start' | 'clear'>
    // The message the composer holds to be rewritten, sent or still waiting.
    editing: { detail?: string; onCancel: () => void } | null
    sessionId: string | null
    mentionsShown: boolean
    composer: ReactNode
}

// Everything under the transcript: what waits on the person, what they are about to send, and the composer.
export function ConversationFooter({ onHeight, coworkerName, composerReplaced, alert, onAcknowledgeAlert, onRunHeldMessage, skillProposals, routineOffer, aboveComposer, machineNotice, replies, onPickReply, side, queue, busy, stopping, onSendQueuedNow, queuedEdit, editing, sessionId, mentionsShown, composer }: ConversationFooterProps) {
    // The message on its way already shows as its bubble in the transcript.
    const waiting = queue.queue.filter(item => item.id !== queue.leavingId)
    return (
        <View onLayout={event => onHeight(event.nativeEvent.layout.height)} style={{ gap: spacing.md, width: '100%', maxWidth: CHAT_COLUMN_MAX_WIDTH, alignSelf: 'center', paddingTop: composerReplaced && !alert ? 0 : spacing.sm }}>
            {alert && (
                <Animated.View entering={RISE_IN_BLOCK} exiting={SINK_OUT_BLOCK} style={{ paddingHorizontal: spacing.md }}>
                    <AlertWidget message={alert.message} onAcknowledge={() => onAcknowledgeAlert(alert)} onRunAnyway={alert.held ? () => onRunHeldMessage(alert) : undefined} />
                </Animated.View>
            )}
            {routineOffer.shown && (
                <Animated.View entering={RISE_IN_BLOCK} exiting={SINK_OUT_BLOCK} style={{ paddingHorizontal: spacing.md }}>
                    <RoutineOfferCard coworkerName={coworkerName} shown={routineOffer.shown} onDecide={decision => void routineOffer.decide(decision)} />
                </Animated.View>
            )}
            {skillProposals.pinned.map(proposal => (
                <Animated.View key={proposal.id} entering={RISE_IN_BLOCK} exiting={SINK_OUT_BLOCK} style={{ paddingHorizontal: spacing.md }}>
                    <PinnedSkillProposal proposal={proposal} pending={skillProposals.pendingId === proposal.id} onDecide={skillProposals.decide} />
                </Animated.View>
            ))}
            {aboveComposer}
            {machineNotice}
            {replies.length > 0 && <Suggestions items={replies} onPick={onPickReply} />}
            {side.current && (
                <Animated.View entering={RISE_IN_BLOCK} exiting={SINK_OUT_BLOCK} style={{ paddingHorizontal: spacing.md }}>
                    <SideQuestionCard side={side.current} name={coworkerName} onClose={side.close} />
                </Animated.View>
            )}
            {waiting.length > 0 && (
                <Animated.View entering={RISE_IN_BLOCK} exiting={SINK_OUT_BLOCK} style={{ paddingHorizontal: spacing.md }}>
                    <QueuedMessagePill items={waiting} busy={busy} pending={stopping} onSendNow={onSendQueuedNow} onRemove={queue.remove} onMove={queue.move} onClear={queuedEdit.clear} editingId={queuedEdit.editingId} onEdit={queuedEdit.start} />
                </Animated.View>
            )}
            {/* The composer's glass goes blank under a parent below full opacity, and when it is laid while
                moving: it comes back in place once a block is answered, and only leaves with a slide. */}
            {editing && <EditingBanner {...editing} />}
            {side.mode && !composerReplaced && (
                <Animated.View entering={RISE_IN_BLOCK} exiting={SINK_OUT_BLOCK} style={{ paddingHorizontal: spacing.md }}>
                    <SideQuestionStrip name={coworkerName} onExit={side.exit} />
                </Animated.View>
            )}
            <MentionsReadOnScreen sessionId={sessionId} shown={mentionsShown} />
            {!composerReplaced && (
                <Animated.View exiting={SlideOutDown.duration(MOTION.base)} style={{ paddingHorizontal: spacing.md }}>
                    {composer}
                </Animated.View>
            )}
        </View>
    )
}
