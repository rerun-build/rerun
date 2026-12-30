'use client'

import { isClaudePlanOffered, isLifetimePlan } from '@rerun/cloud/billing'
import { BudgetExhaustedNotice } from '@rerun/cloud/billing.client'
import type { ComponentProps } from 'react'

import { Message, MessageContent } from '@/components/ai-elements/message'
import { useWorkspaceManager } from '@/components/brand/useWorkspaceManager'
import { LimitPauseDivider } from '@/components/chat/LimitPauseDivider'
import { ProviderErrorNotice } from '@/components/chat/ProviderErrorNotice'
import { useRerunCredit } from '@/hooks/useRerunCredit'
import { resumesByItself, type ChatErrorKind } from '@/lib/chat-error'
import { useSession } from '@/supabase/session/SessionProvider'

type BudgetNoticeProps = ComponentProps<typeof BudgetExhaustedNotice>

/** What every credit notice of a conversation says of the workspace: its plan, its credit, who manages it. */
export function useBudgetNotice(): Pick<BudgetNoticeProps, 'trialing' | 'paused' | 'noCredit' | 'closed' | 'lifetime' | 'claudePlanOffered' | 'manager'> {
    const { workspace } = useSession()
    const rerunCredit = useRerunCredit()
    const manager = useWorkspaceManager()
    return { trialing: workspace?.subscription_status === 'trialing', paused: !!rerunCredit.paused, noCredit: rerunCredit.budgetMicros === 0, closed: !!rerunCredit.closed, lifetime: isLifetimePlan(workspace), claudePlanOffered: isClaudePlanOffered(workspace), manager }
}

type ConversationErrorNoticeProps = {
    error: { kind: ChatErrorKind; message: string }
    // When the run, paused on a spent plan or a routine's endpoint that failed every attempt, carries on by itself.
    limitResumesAt: string | null
    limit?: Omit<ComponentProps<typeof LimitPauseDivider>, 'kind' | 'message' | 'resumesAt'>
    budget?: Partial<BudgetNoticeProps>
    provider?: Omit<ComponentProps<typeof ProviderErrorNotice>, 'kind' | 'message'>
}

/**
 * Why the last turn of a conversation failed, the same way in a coworker's chat and the Chief of
 * Staff's: a pause until a spent plan comes back, the Rerun credit that ran out, or what the provider
 * or the machine answered. Each surface adds the ways out it has.
 */
export function ConversationErrorNotice({ error, limitResumesAt, limit, budget, provider }: ConversationErrorNoticeProps) {
    const budgetNotice = useBudgetNotice()
    if (error.kind !== 'budget' && resumesByItself(error.kind) && limitResumesAt) return <LimitPauseDivider kind={error.kind} message={error.message} resumesAt={limitResumesAt} {...limit} />
    return (
        <Message from="assistant">
            <MessageContent>{error.kind === 'budget' ? <BudgetExhaustedNotice {...budgetNotice} {...budget} /> : <ProviderErrorNotice kind={error.kind} message={error.message} {...provider} />}</MessageContent>
        </Message>
    )
}
