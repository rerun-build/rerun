'use client'

import { singleChoiceOptions } from '@rerun/contracts'
import { useEffect, useRef, useState } from 'react'

import { usePeekAnswer, type PeekNotice } from '@/components/notifications/PendingRequestPeekBody'
import type { InboxItem } from '@/hooks/useInboxItems'
import { useInboxPeek, type InboxPeek } from '@/hooks/useInboxPeek'
import { pendingApprovals, pendingQuestions } from '@/lib/chat-hitl'
import { replyTextOf } from '@/lib/chat/reply-text'

type GlanceDecision = 'approve' | 'decline'

// `ready` false while the request is read: its controls show, held, rather than appear under the reader's pointer.
// `choices`: the options of a question that takes one of them, each a whole answer to `reply` with.
// `reply` resolves false when the answer did not go, for the field to keep its text.
export type GlanceRequest = { form: 'reply' | 'decide'; ready: boolean; sending: boolean; notice: PeekNotice | null; choices: string[]; reply: (text: string) => Promise<boolean>; decide: (decision: GlanceDecision) => void }

// `prompt`: what the request asks, read in its conversation, for an entry that came without its words.
// `reading` while that read is on its way.
export type GlanceRead = { prompt: string | null; reading: boolean; request: GlanceRequest | null }

const FORM_OF: Record<string, GlanceRequest['form']> = { awaiting_question: 'reply', awaiting_approval: 'decide' }

/**
 * What answers a request in the glance: one question takes a line of text, one approval a yes or a no,
 * sent the way the inbox sends them. Anything else (several questions, a secret, an app to connect)
 * needs its conversation: `request` null. `onSettled` runs once the answer went (`answered`), or the request
 * was gone already. `preread`: the request as a caller already read it, never read again here.
 */
export function useGlanceRequest(item: InboxItem, onSettled: (answered: boolean) => void, preread?: InboxPeek): GlanceRead {
    const form = item.sessionIds || item.mention ? undefined : FORM_OF[item.status]
    const { peek, answer, decide } = useInboxPeek({ agentId: item.agentId, sessionId: item.id, engineSessionId: item.engineSessionId }, !!form, undefined, preread)
    const settledRef = useRef(onSettled)
    useEffect(() => {
        settledRef.current = onSettled
    })
    const { phase, notice, submit, rearm } = usePeekAnswer({ answer, decide }, () => settledRef.current(true), 0)
    const stale = phase.step === 'stale'
    // The conversation asked again after an answer came too late: the new request gets its controls back.
    const requestId = peek.state === 'ready' ? (peek.peek.pending?.toolCallId ?? null) : undefined
    const [shownRequest, setShownRequest] = useState(requestId)
    if (requestId !== undefined && requestId !== shownRequest) {
        setShownRequest(requestId)
        if (stale) rearm()
    }
    useEffect(() => {
        if (stale) settledRef.current(false)
    }, [stale])

    if (!form || peek.state === 'unreadable') return { prompt: null, reading: false, request: null }
    const pending = peek.state === 'ready' ? peek.peek.pending : null
    const questions = pending?.kind === 'question' ? pendingQuestions(pending.input) : []
    const approvals = pending?.kind === 'approval' ? pendingApprovals(pending.input) : []
    const answerable = form === 'reply' ? questions.length === 1 : approvals.length === 1
    const prompt = peek.state === 'ready' ? (questions.length === 1 ? questions[0].question : approvals.length === 1 ? approvals[0].action : peek.peek.ask) || null : null
    if (peek.state === 'ready' && !answerable) return { prompt, reading: false, request: null }

    return {
        prompt,
        reading: peek.state === 'loading',
        request: {
            form,
            ready: peek.state === 'ready',
            sending: phase.step !== 'asking',
            notice,
            choices: singleChoiceOptions(questions),
            reply: async text => {
                const message = pending && replyTextOf({ action: 'reply', text }, pending)
                return message ? submit(message) : false
            },
            decide: decision => {
                const message = pending && replyTextOf({ action: decision === 'approve' ? 'approve' : 'deny', toolCallId: pending.toolCallId }, pending)
                if (message) void submit(message)
            },
        },
    }
}
