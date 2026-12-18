'use client'

import type { UIMessage } from 'ai'
import { memo, type ReactElement, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { usePrefersReducedMotion } from '@rerun/ui/motion'

import type { ReadChatFile } from '@/components/chat/AttachmentLightbox'
import { MessageView, type MessageViewProps } from '@/components/chat/MessageView'
import type { RawUrlFor } from '@/lib/files/raw-url'

type FloatingMessageProps = {
    message: UIMessage
    isActive?: boolean
    settled?: MessageViewProps['settled']
    rawUrlFor?: RawUrlFor
    readFile?: ReadChatFile
    sharedFiles?: MessageViewProps['sharedFiles']
    renderToolPart?: MessageViewProps['renderToolPart']
    mentions?: MessageViewProps['mentions']
    onStopTask?: MessageViewProps['onStopTask']
    onRegenerate?: MessageViewProps['onRegenerate']
    onRateMessage?: MessageViewProps['onRateMessage']
    feedbackRating?: MessageViewProps['feedbackRating']
    hitlCall?: MessageViewProps['hitlCall']
    showQuickReplies?: boolean
    onSendMessage?: MessageViewProps['onSendMessage']
    onOpenThread?: MessageViewProps['onOpenThread']
    onDraftReply?: MessageViewProps['onDraftReply']
    onOpenTable?: MessageViewProps['onOpenTable']
    turnTables?: MessageViewProps['turnTables']
    createdAt?: MessageViewProps['createdAt']
    opensThread?: MessageViewProps['opensThread']
    turnRunning?: MessageViewProps['turnRunning']
    wroteNothing?: MessageViewProps['wroteNothing']
    /** Takes the message inside its entrance: the row it wraps it in never replays the animation. */
    wrap?: (message: UIMessage, view: ReactElement) => ReactNode
}

export const FloatingMessage = memo(function FloatingMessage({ message, isActive, settled, rawUrlFor, readFile, sharedFiles, renderToolPart, mentions, onStopTask, onRegenerate, onRateMessage, feedbackRating, hitlCall, showQuickReplies, onSendMessage, onOpenThread, onDraftReply, onOpenTable, turnTables, createdAt, opensThread, turnRunning, wroteNothing, wrap }: FloatingMessageProps) {
    const reducedMotion = usePrefersReducedMotion()
    const view = <MessageView message={message} isActive={isActive} settled={settled} rawUrlFor={rawUrlFor} readFile={readFile} sharedFiles={sharedFiles} renderToolPart={renderToolPart} mentions={mentions} onStopTask={onStopTask} onRegenerate={onRegenerate} onRateMessage={onRateMessage} feedbackRating={feedbackRating} hitlCall={hitlCall} showQuickReplies={showQuickReplies} onSendMessage={onSendMessage} onOpenThread={onOpenThread} onDraftReply={onDraftReply} onOpenTable={onOpenTable} turnTables={turnTables} createdAt={createdAt} opensThread={opensThread} turnRunning={turnRunning} wroteNothing={wroteNothing} />

    return (
        <motion.div
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 14, filter: 'blur(8px)' }}
            // The blur leaves no filter behind: one per message would weigh on every scroll of a long conversation.
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, filter: 'blur(0px)', transitionEnd: { filter: 'none' } }}
            transition={{ duration: reducedMotion ? 0 : 0.38, ease: [0.22, 1, 0.36, 1] }}
        >
            {/* Same rendering as an agent's chat: text, reasoning, grouped tool calls, table cards.
                No `agentId`, since the Foreman is not one: it would open the panels of a board
                coworker that does not exist. Its tables open on its own card (`onOpenTable`). */}
            {wrap ? wrap(message, view) : view}
        </motion.div>
    )
})
