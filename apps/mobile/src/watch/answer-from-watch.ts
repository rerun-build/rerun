import type { ConversationReply } from '@rerun/contracts'

import { replyToConversation } from '@/api/chat'
import { ApiError, type Caller } from '@/api/client'
import { translatorFor } from '@/i18n/translator'
import { backgroundCaller } from '@/notifications/background-caller'

import type { WatchAnswerRequest, WatchOutcome } from './watch-link'

export function replyOfWatch({ action, toolCallId, text }: Pick<WatchAnswerRequest, 'action' | 'toolCallId' | 'text'>): ConversationReply | null {
    if (action === 'reply') {
        const trimmed = text?.trim()
        if (!trimmed) return null
        return toolCallId ? { action: 'reply', toolCallId, text: trimmed } : { action: 'reply', text: trimmed }
    }
    return toolCallId ? { action, toolCallId } : null
}

function receiptOf(request: WatchAnswerRequest): string {
    const t = translatorFor('mobileHome')
    if (request.action === 'approve') return t('inbox.decision.approved')
    if (request.action === 'deny') return t('inbox.decision.declined')
    return t('inbox.decision.sent', { answer: request.text?.trim() ?? '' })
}

// An answer given on the watch, sent from the phone as the push's buttons send theirs: the watch holds no
// session, in the workspace the watch names (its crew's, or the push's). A 409 means it was answered
// meanwhile elsewhere: the watch lets the request go.
export async function answerFromWatch(request: WatchAnswerRequest, callerOf: () => Promise<Caller | null> = () => backgroundCaller(request.workspaceId)): Promise<WatchOutcome> {
    const t = translatorFor('mobileHome')
    const outcome = (status: WatchOutcome['status'], receipt: string): WatchOutcome => ({ kind: 'outcome', id: request.id, sessionId: request.sessionId, status, receipt })
    const reply = replyOfWatch(request)
    if (!reply) return outcome('failed', t('inbox.decision.failed'))
    try {
        const caller = await callerOf()
        if (!caller) return outcome('failed', t('inbox.decision.failed'))
        await replyToConversation(caller, request.sessionId, reply)
        return outcome('sent', receiptOf(request))
    } catch (error) {
        if (error instanceof ApiError && error.status === 409) return outcome('answered', '')
        console.warn('[watch] the answer was not sent', error)
        return outcome('failed', t('inbox.decision.failed'))
    }
}
