'use server'

import type { MessageReaction } from '@rerun/contracts'

import { setMessageReaction } from '@/app/api/_services/conversation-reactions.service'
import { ApiError } from '@/lib/api-error'
import { failure, failureOf, type ActionFailure } from '@/lib/i18n/action-error'

export async function setMessageReactionAction(sessionId: string, messageId: string, emoji: string, reacted: boolean): Promise<{ ok: true; reactions: MessageReaction[] } | ActionFailure> {
    try {
        return { ok: true, reactions: await setMessageReaction(sessionId, messageId, { emoji, reacted }) }
    } catch (err) {
        if (err instanceof ApiError && err.code) return failure(err.code)
        return failureOf(err)
    }
}
