'use client'

import { approvalApproverId } from '@rerun/contracts'
import type { ApprovalApprover } from '@rerun/ui/chat'
import { useKitTranslations } from '@rerun/ui/locale'
import { useEffect, useState } from 'react'

import { getAwaitedApproverAction, type AwaitedApprover } from '@/app/api/_actions/approver.actions'
import type { ComposerGate } from '@/components/chat/ChatComposer'
import { useOptionalSession } from '@/supabase/session/SessionProvider'

type PendingCard = { kind: string; input: Record<string, unknown> } | null | undefined

// A setting changed meanwhile shows within this delay, without a read per render.
const READ_AGAIN_AFTER_MS = 30_000

const reads = new Map<string, { at: number; answer: Promise<AwaitedApprover | null> }>()

function readAwaited(agentId: string, approverId: string): Promise<AwaitedApprover | null> {
    const key = `${agentId}:${approverId}`
    const kept = reads.get(key)
    if (kept && Date.now() - kept.at < READ_AGAIN_AFTER_MS) return kept.answer
    const answer = getAwaitedApproverAction(agentId, approverId).catch(() => null)
    reads.set(key, { at: Date.now(), answer })
    return answer
}

/**
 * The member an approval card waits on, as `ActionApprovalBlock` reads it: undefined for a card anyone
 * in the chat answers (the coworker's setting no longer names its approver, or they left), or one
 * addressed to the reader; null while the hub is asked, when the card is drawn neither way.
 */
export function useApprovalApprover(pending: PendingCard, agentId: string | null | undefined): ApprovalApprover | undefined | null {
    const userId = useOptionalSession()?.user?.id
    const approverId = pending?.kind === 'approval' ? approvalApproverId(pending.input) : null
    const asked = approverId && agentId && approverId !== userId ? `${agentId}:${approverId}` : null
    const [answer, setAnswer] = useState<{ asked: string; approver: AwaitedApprover | null } | null>(null)

    useEffect(() => {
        if (!asked || !agentId || !approverId) return
        let active = true
        void readAwaited(agentId, approverId).then(approver => {
            if (active) setAnswer({ asked, approver })
        })
        return () => {
            active = false
        }
    }, [asked, agentId, approverId])

    if (!asked) return undefined
    if (answer?.asked !== asked) return null
    return answer.approver ?? undefined
}

const KEEP_DRAFT = () => {}

// Whatever another member sends under an approval addressed to someone else would read as the answer:
// the engine refuses it, so the composer stays on screen but waits, the draft kept (`held`). Any other
// time the chat's own gate applies.
export function useApproverComposerGate(pending: PendingCard, agentId: string | null | undefined, otherwise: ComposerGate): { gate: ComposerGate; held: boolean } {
    const approver = useApprovalApprover(pending, agentId)
    const t = useKitTranslations()
    if (!approver) return { gate: otherwise, held: false }
    return { gate: { ready: false, onBlocked: KEEP_DRAFT, disabledReason: t('chat.actionApproval.waitingFor', { name: approver.name }) }, held: true }
}
