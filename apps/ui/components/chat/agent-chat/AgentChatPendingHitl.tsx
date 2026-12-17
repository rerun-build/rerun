'use client'

import type { QuestionFormHandle } from '@rerun/ui/chat'
import { motion } from 'motion/react'
import type { ComponentProps, Ref, RefObject } from 'react'

import { ActionApprovalBlock } from '@/components/chat/ActionApprovalBlock'
import { ComputerAccessBlock } from '@/components/chat/computer/ComputerAccessBlock'
import { ComputerLinkBlock } from '@/components/chat/computer/ComputerLinkBlock'
import { FeatureRequestBlock } from '@/components/chat/feature-request/FeatureRequestBlock'
import { McpSignInBlock } from '@/components/chat/McpSignInBlock'
import { QuestionForm } from '@/components/chat/QuestionForm'
import { SecretRequestBlock } from '@/components/chat/SecretRequestBlock'
import { SpendRequestBlock } from '@/components/chat/spend/SpendRequestBlock'
import { ServiceSuggestionBlock } from '@/components/services/ServiceSuggestionBlock'
import { useApprovalApprover } from '@/hooks/useApprovalApprover'
import { HITL_CANCELLED, pendingApprovals, pendingFeatureRequest, pendingMcpSignIn, pendingQuestions, pendingSecrets, pendingServices, serializeApprovalDecisions, type PendingHitl, type SpendDecision } from '@/lib/chat-hitl'

type AgentChatPendingHitlProps = {
    pending: PendingHitl
    agentId: string
    agentName: string
    sessionId: string | null
    blockRef: Ref<HTMLDivElement>
    questionFormRef: RefObject<QuestionFormHandle | null>
    // A pending question's free answer is the field the mentions write into.
    textareaRef: ComponentProps<typeof QuestionForm>['textareaRef']
    textareaProps: ComponentProps<typeof QuestionForm>['textareaProps']
    send: (message: { text: string }) => boolean
    submitSpend: (decision: SpendDecision) => Promise<void>
    // Closing a block ends the conversation without answering it.
    dismiss: (toolCallId: string) => void
}

/**
 * The request a coworker's turn stopped on, at the end of its conversation: answering it sends a plain
 * message of the user that resumes the run. The takeover of a browser is drawn by the live screen.
 */
export function AgentChatPendingHitl({ pending, agentId, agentName, sessionId, blockRef, questionFormRef, textareaRef, textareaProps, send, submitSpend, dismiss }: AgentChatPendingHitlProps) {
    const reply = (text: string) => send({ text })
    const approver = useApprovalApprover(pending, agentId)
    return (
        <motion.div key={pending.toolCallId} ref={blockRef} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: [0.4, 0, 0.2, 1] }}>
            {pending.kind === 'question' && <QuestionForm inline ref={questionFormRef} target={{ kind: 'agent', agentId }} questions={pendingQuestions(pending.input)} onSend={reply} onCancel={() => dismiss(pending.toolCallId)} textareaRef={textareaRef} textareaProps={textareaProps} />}
            {pending.kind === 'approval' && approver !== null && <ActionApprovalBlock inline approvals={pendingApprovals(pending.input)} approver={approver} onSubmit={decisions => send({ text: serializeApprovalDecisions(decisions) })} />}
            {pending.kind === 'secret' && agentId && <SecretRequestBlock inline agentId={agentId} sessionId={sessionId ?? null} secrets={pendingSecrets(pending.input)} reason={typeof pending.input.reason === 'string' ? pending.input.reason : undefined} onDone={reply} onSkip={() => send({ text: HITL_CANCELLED.secret })} onDismiss={() => dismiss(pending.toolCallId)} />}
            {pending.kind === 'computer' && <ComputerAccessBlock input={pending.input} output={pending.output} coworkerName={agentName} onReply={reply} />}
            {pending.kind === 'computerLink' && <ComputerLinkBlock input={pending.input} coworkerName={agentName} onReply={reply} />}
            {pending.kind === 'feature' && <FeatureRequestBlock request={pendingFeatureRequest(pending.input)} toolCallId={pending.toolCallId} onSent={reply} onSkip={() => send({ text: HITL_CANCELLED.feature })} />}
            {pending.kind === 'spend' && <SpendRequestBlock input={pending.input} output={pending.output} onSubmit={decision => void submitSpend(decision)} />}
            {pending.kind === 'mcp' && agentId && <McpSignInBlock inline agentId={agentId} {...pendingMcpSignIn(pending.input)} onDone={reply} onSkip={() => send({ text: HITL_CANCELLED.mcp })} />}
            {pending.kind === 'service' && agentId && <ServiceSuggestionBlock inline agentId={agentId} services={pendingServices(pending.input)} onDone={reply} />}
        </motion.div>
    )
}
